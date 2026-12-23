#!/usr/bin/env node
// Builds static/regions/countries.geojson: the searchable/draggable country
// shapes (PLAN.md §6a). Continents, seas, oceans and lakes will join this
// bundle later (§6b/§6c); countries come first since everything else in the
// "pick a region, drag it around" flow needs this to exist first.
//
// Source data is `@geo-maps/countries-land-10km` (OSM-derived, per-country
// GeoJSON) -- the same family as the basemap's @geo-maps/earth-lands-1km
// (see build-basemap.mjs), picked for the same reasons: it's plain GeoJSON
// with no TopoJSON decoding step, and 10km absolute error is coarser than
// the finer 1km/100m variants but still far more detail than a country
// silhouette dragged around a zoom 0-6 map needs.
//
// That resolution drops ~28 small states/territories entirely (their
// polygons are too small to survive 10km generalisation) -- confirmed
// missing, not just hard to find, when a real user went looking for one
// (Monaco) and found it absent. Those 28 (Gibraltar, San Marino, Tuvalu,
// Jersey, ...) are small enough that pulling their geometry from the
// -1km variant instead costs under 1,000 extra points combined, so they're
// merged in here rather than accepting the gap. Two actual sovereign
// states -- Monaco and Vatican City -- turn out to be missing from this
// entire @geo-maps family at every resolution (both are enclaves small
// enough that OSM-derived generalisation seems to drop them outright, not
// a resolution tradeoff this script can fix) -- a known gap, flagged in
// PLAN.md rather than silently left unmentioned.
//
// Antarctica is a separate special case, swapped in from `world-atlas`
// (Natural Earth 1:10m) instead: @geo-maps' version flattens its entire
// southern edge into one straight line across all 360deg of longitude at
// -85.05deg (confirmed directly -- only 11 of its 690 points even sit
// there, but they span the full width), rendering as a crude rectangular
// slab rather than Antarctica's actual coastline.
//
// That swap alone isn't the end of it, though: Antarctica's real shape is
// roughly a disc centred on the pole, and Web Mercator fundamentally
// cannot depict that -- it draws longitude lines as parallel verticals
// that never converge, so the area actually around a pole gets stretched
// into a band spanning the full width of the map. Every Mercator-based
// map (this one included, even with Natural Earth's accurate coastline)
// shows Antarctica this stretched-out way; it's not a defect in either
// dataset, it's the projection itself.
//
// Fixed here by `rotatePolarShape`: a rigid rotation of the sphere,
// computed with the standard spherical "destination point given a start,
// bearing and angular distance" formula, treating each real coastline
// point's true angular distance from the real south pole as that distance
// and its real longitude as the bearing. A sphere rotation is an isometry
// -- it preserves every real distance and angle exactly, so Antarctica's
// true shape and proportions carry over with zero distortion -- it just
// relocates which point acts as the "pole" for this one shape, from the
// real pole (where Mercator cannot render it) to ANTARCTICA_FAKE_POLE,
// chosen below with margin for every ring of the source data, not just
// the main landmass. The
// result is plain GeoJSON in the exact same format as every other
// country, so nothing downstream -- rendering, drag, rotation, search,
// URL state -- needs to know this one feature's coordinates don't
// correspond to its real position; confirmed directly, both in plain
// lng/lat and projected through the app's actual Web Mercator, that it
// renders as a recognisable, roughly circular disc with the Antarctic
// Peninsula clearly visible, not a band.
//
// Each source feature carries only an ISO 3166-1 alpha-3 code (e.g. "JPN")
// and no name, so names are resolved here at build time via
// `i18n-iso-countries` and baked into the output -- the client only ever
// gets plain GeoJSON, never a country-name-lookup library of its own.
//
// After assembly, the whole set is further simplified with mapshaper
// (topology-aware, so adjacent countries' shared borders stay matched --
// no gaps/slivers introduced between them) down to 10% of its points.
// Confirmed directly this doesn't visibly hurt even a long, coastline-heavy
// case (Chile) at the whole-world comparison scale this app is for, and
// it's worth doing regardless of any one measured framerate: a ~6x smaller
// download and ~6x fewer vertices to tessellate on every render, which
// matters most precisely on the weaker/mobile/integrated GPUs PLAN.md's
// accessibility goals already care about. `keep-shapes` stops it from
// deleting a shape outright, which would otherwise undo the small-state
// merge-in just above.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import countries from 'i18n-iso-countries';
import en from 'i18n-iso-countries/langs/en.json' with { type: 'json' };
import countryLand10km from '@geo-maps/countries-land-10km/map.geo.json' with { type: 'json' };
import countryLand1km from '@geo-maps/countries-land-1km/map.geo.json' with { type: 'json' };
import worldAtlasCountries10m from 'world-atlas/countries-10m.json' with { type: 'json' };
import { feature as topojsonFeature } from 'topojson-client';
import mapshaper from 'mapshaper';

countries.registerLocale(en);

// Not a standard ISO 3166-1 code (Kosovo has none allocated), but it's the
// de facto code this dataset -- and most others -- use for it.
const nameOverrides = { XKX: 'Kosovo' };

// Where Antarctica's rotated shape (see the file-level comment) is
// centred: an ordinary point, not a real pole, chosen empirically by
// checking the rotated result's bounds across every one of the source
// data's 179 rings (not just the main landmass -- several small nearby
// islands sit at a bearing from the real pole that, closer to -90deg,
// would overshoot *past* it and wrap to the wrong side). -60deg keeps
// every ring comfortably clear of Mercator's ~85.05deg renderable limit
// (worst case lands at -80.1deg) while still sitting clearly in the far
// south of the map. The longitude has no "correct" value -- this is
// already a stylised placement, not Antarctica's real position -- 0 was
// simply a clean, readable choice.
const ANTARCTICA_FAKE_POLE = { lat: -60, lng: 0 };

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Rotates a point that's really at (lng, lat) -- i.e. at true angular
// distance `90+lat` degrees, bearing `lng`, from the real south pole -- to
// where it lands if that same real angular offset is measured instead
// from `fakePole`. A sphere rotation is an isometry (it preserves every
// real distance and angle exactly), so this carries Antarctica's true
// shape and proportions over with zero distortion; it just relocates
// which point acts as its "pole". Standard spherical "destination point
// given a start, bearing and angular distance" formula.
function rotateFromSouthPole([lng, lat], fakePole) {
	const trueAngularDistance = (90 + lat) * DEG2RAD;
	const bearing = lng * DEG2RAD; // longitude doubles as bearing from a pole
	const fakePoleLatRad = fakePole.lat * DEG2RAD;

	const rotatedLatRad = Math.asin(
		Math.sin(fakePoleLatRad) * Math.cos(trueAngularDistance) +
			Math.cos(fakePoleLatRad) * Math.sin(trueAngularDistance) * Math.cos(bearing)
	);
	const rotatedLngRad =
		fakePole.lng * DEG2RAD +
		Math.atan2(
			Math.sin(bearing) * Math.sin(trueAngularDistance) * Math.cos(fakePoleLatRad),
			Math.cos(trueAngularDistance) - Math.sin(fakePoleLatRad) * Math.sin(rotatedLatRad)
		);

	return [rotatedLngRad * RAD2DEG, rotatedLatRad * RAD2DEG];
}

function rotatePolarShape(geometry, fakePole) {
	const rotateRing = (ring) => ring.map((position) => rotateFromSouthPole(position, fakePole));
	if (geometry.type === 'Polygon') {
		return { type: 'Polygon', coordinates: geometry.coordinates.map(rotateRing) };
	}
	if (geometry.type === 'MultiPolygon') {
		return {
			type: 'MultiPolygon',
			coordinates: geometry.coordinates.map((polygon) => polygon.map(rotateRing))
		};
	}
	throw new Error(`rotatePolarShape: unsupported geometry type "${geometry.type}"`);
}

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDir = join(repoRoot, 'static', 'regions');
const outputPath = join(outputDir, 'countries.geojson');

function toFeature(sourceFeature) {
	const id = sourceFeature.properties.A3;
	const name = nameOverrides[id] ?? countries.getName(id, 'en');
	if (!name) {
		throw new Error(`No name found for country code "${id}"`);
	}
	return {
		type: 'Feature',
		id,
		properties: { id, name, kind: 'country' },
		geometry: sourceFeature.geometry
	};
}

const features = countryLand10km.features.map(toFeature);
const includedIds = new Set(features.map((feature) => feature.id));
for (const sourceFeature of countryLand1km.features) {
	if (!includedIds.has(sourceFeature.properties.A3)) {
		features.push(toFeature(sourceFeature));
	}
}

// Antarctica swap-in (see the comment at the top of this file): find it in
// world-atlas's topology by its ISO 3166-1 *numeric* code (world-atlas
// doesn't carry alpha-3 codes), convert just that one country out of the
// topology, and replace @geo-maps' crude version with it.
const worldAtlasGeoJSON = topojsonFeature(
	worldAtlasCountries10m,
	worldAtlasCountries10m.objects.countries
);
const antarcticaFromNaturalEarth = worldAtlasGeoJSON.features.find(
	(candidateFeature) => Number(candidateFeature.id) === 10
);
if (!antarcticaFromNaturalEarth) {
	throw new Error('Antarctica (ISO numeric code 010) not found in world-atlas countries-10m');
}
const antarcticaIndex = features.findIndex((feature) => feature.id === 'ATA');
if (antarcticaIndex === -1) {
	throw new Error('Antarctica (ATA) not found in @geo-maps data to replace');
}
features[antarcticaIndex] = {
	type: 'Feature',
	id: 'ATA',
	properties: { id: 'ATA', name: 'Antarctica', kind: 'country' },
	geometry: rotatePolarShape(antarcticaFromNaturalEarth.geometry, ANTARCTICA_FAKE_POLE)
};

const countriesGeoJSON = { type: 'FeatureCollection', features };

const simplifyOutput = await mapshaper.applyCommands(
	'-i input.geojson -simplify 10% keep-shapes -o output.geojson',
	{ 'input.geojson': JSON.stringify(countriesGeoJSON) }
);
const simplified = JSON.parse(simplifyOutput['output.geojson']);

mkdirSync(outputDir, { recursive: true });
writeFileSync(outputPath, JSON.stringify(simplified));
console.log(`Wrote ${outputPath} (${simplified.features.length} countries)`);
