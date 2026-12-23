#!/usr/bin/env node
// Builds the searchable/draggable shapes behind PLAN.md §6a/§6b/§6c:
// static/regions/countries.geojson, continents.geojson, seas-oceans.geojson
// and lakes.geojson.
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
// states -- Monaco and Vatican City -- stay missing even from -1km (both
// are enclaves small enough that generalisation drops them outright at
// that resolution too); a further -100m fallback tier picks up anything
// still missing after both of the above (confirmed to include both, and
// checked systematically against the ISO 3166-1 list, not just these two
// by name) -- this third tier is checked last, and only for the handful
// of codes still missing by then, so it doesn't cost more than a few
// hundred extra points despite the much finer resolution it draws from.
//
// Scotland and Wales aren't sovereign states, so they have no ISO 3166-1
// code and no presence in any of the above at all. Their shapes come from
// a different, one-off source instead: Natural Earth's admin-1 (states/
// provinces) dataset, fetched once from its GitHub mirror
// (nvkelso/natural-earth-vector), with each one's `geonunit` property
// grouping its county-level pieces into the four UK constituent countries
// (confirmed directly: England/Scotland/Wales/Northern Ireland are exactly
// the four distinct `geonunit` values for `admin: "United Kingdom"`).
// Dissolved per nation and trimmed down to just geometry + id + name,
// committed as scripts/data/uk-nations.geojson rather than fetched live on
// every build -- these boundaries don't change, and a live multi-megabyte
// fetch on every build/CI run isn't worth the fragility for data this
// static. Deliberately excluded from the continent dissolve below: their
// land is already part of the United Kingdom's own shape, so including
// them too would double it up.
//
// Seas, oceans and large lakes (§6b) turn out not to need the second data
// source (marineregions.org's IHO Sea Areas) PLAN.md originally expected:
// Natural Earth's own `ne_10m_geography_marine_polys` already carries real
// named polygons -- not just label points -- for both, with a `featurecla`
// of "ocean" (7 entries; the Atlantic and Pacific are each split into
// North/South, Natural Earth's own convention, kept as-is rather than
// redissolved) or "sea" (71). Filtered to just those two classes -- this
// file also carries bays, gulfs, straits, fjords and the like, which
// weren't asked for. Large lakes come from the separate `ne_10m_lakes`
// (1,355 lakes total at every size); cut down to `scalerank <= 1` (29),
// Natural Earth's own prominence ranking, which confirmed directly to
// land on recognisable, globally-known lakes (the Great Lakes, the African
// Great Lakes, Baikal, Titicaca, ...) without pulling in the long tail of
// minor ones. Both fetched once from the same GitHub mirror as the UK
// nations data above, trimmed to id/name/kind/geometry and committed as
// scripts/data/seas-oceans.geojson and scripts/data/lakes.geojson for the
// same reason -- large, static reference data, not worth a live fetch on
// every build. No ISO-style code exists for any of these, so ids are a
// slug of the name instead (e.g. "sea:black-sea"), confirmed unique within
// each kind.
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
// the main landmass. The result is plain GeoJSON in the exact same format
// as every other feature, so nothing downstream -- rendering, drag,
// rotation, search, URL state -- needs to know this one feature's
// coordinates don't correspond to its real position; confirmed directly,
// both in plain lng/lat and projected through the app's actual Web
// Mercator, that it renders as a recognisable, roughly circular disc with
// the Antarctic Peninsula clearly visible, not a band.
//
// This rotated shape ends up in continents.geojson only, not
// countries.geojson -- Antarctica has no government and isn't a country
// in the sense every other entry here is, and now that continents exist
// as their own kind, keeping it as a second, identically-shaped "country"
// entry alongside the continent would just be a confusing duplicate with
// nothing to usefully distinguish it.
//
// Continents (PLAN.md §6c) are dissolved from these per-country shapes
// (before simplification, so adjacent borders are still exact, and before
// Scotland/Wales are merged in, so their land isn't double-counted on top
// of the United Kingdom's own shape) using `countries-list`'s ISO
// alpha-2 -> continent mapping (Kosovo has no standard code to look up,
// so it's a manual override, same as its name above). Fixed set of 7
// (the standard model, per PLAN.md §3), Antarctica included via the
// rotated shape above.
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
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import countries from 'i18n-iso-countries';
import en from 'i18n-iso-countries/langs/en.json' with { type: 'json' };
import countryLand10km from '@geo-maps/countries-land-10km/map.geo.json' with { type: 'json' };
import countryLand1km from '@geo-maps/countries-land-1km/map.geo.json' with { type: 'json' };
import countryLand100m from '@geo-maps/countries-land-100m/map.geo.json' with { type: 'json' };
import worldAtlasCountries10m from 'world-atlas/countries-10m.json' with { type: 'json' };
import { feature as topojsonFeature } from 'topojson-client';
import mapshaper from 'mapshaper';
import { countries as continentByAlpha2 } from 'countries-list';

countries.registerLocale(en);

// Not a standard ISO 3166-1 code (Kosovo has none allocated), but it's the
// de facto code this dataset -- and most others -- use for it.
const nameOverrides = { XKX: 'Kosovo' };

// `countries-list`'s continent codes don't cover Kosovo either, for the
// same reason -- same manual override approach as its name just above.
const continentOverrides = { XKX: 'EU' };

const CONTINENT_NAMES = {
	AF: 'Africa',
	AN: 'Antarctica',
	AS: 'Asia',
	EU: 'Europe',
	NA: 'North America',
	// "Australia/Oceania", not just "Oceania" -- matches the name PLAN.md
	// §3/§6c settled on for this one, to flag that it bundles Australia in
	// with the Pacific island nations rather than listing it separately.
	OC: 'Australia/Oceania',
	SA: 'South America'
};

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

const sovereignFeatures = countryLand10km.features.map(toFeature);
const includedIds = new Set(sovereignFeatures.map((feature) => feature.id));
for (const sourceFeature of countryLand1km.features) {
	if (!includedIds.has(sourceFeature.properties.A3)) {
		sovereignFeatures.push(toFeature(sourceFeature));
		includedIds.add(sourceFeature.properties.A3);
	}
}
// Final fallback tier (see the file-level comment): whatever's still
// missing by now -- confirmed to be just Monaco and Vatican City, by
// checking every ISO 3166-1 alpha-3 code this library knows, not only
// those two by name -- gets pulled from -100m instead.
for (const code of Object.keys(countries.getAlpha3Codes())) {
	if (includedIds.has(code)) continue;
	const sourceFeature = countryLand100m.features.find((f) => f.properties.A3 === code);
	if (sourceFeature) {
		sovereignFeatures.push(toFeature(sourceFeature));
		includedIds.add(code);
	}
}

// Antarctica (see the file-level comment) is pulled from world-atlas for
// its coastline detail and rotated for continents.geojson, but -- unlike
// every other entry here -- deliberately left out of countries.geojson
// itself: find it in world-atlas's topology by its ISO 3166-1 *numeric*
// code (world-atlas doesn't carry alpha-3 codes), and remove @geo-maps'
// own (crude) Antarctica entry rather than keeping it alongside.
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
const antarcticaContinentGeometry = rotatePolarShape(
	antarcticaFromNaturalEarth.geometry,
	ANTARCTICA_FAKE_POLE
);
const countryFeatures = sovereignFeatures.filter((feature) => feature.id !== 'ATA');

// Continents (see the file-level comment), dissolved from the sovereign
// countries alone -- before Scotland/Wales are merged in below, so their
// land isn't double-counted on top of the United Kingdom's own shape.
// Antarctica's continent code ('AN') is excluded here -- not just the
// mainland itself, but also several small, real, far-flung sub-Antarctic
// territories this dataset classifies under it (Bouvet Island, South
// Georgia, the French Southern Territories, ...). Dissolving those in
// at their real (unrotated) positions alongside the rotated mainland
// would scatter them nowhere near it, undoing the whole point of the
// rotation; left out here, the already-verified rotated shape above is
// used as the entire continent on its own, same as it is for the country.
const byContinent = new Map();
for (const feature of countryFeatures) {
	const alpha2 = countries.alpha3ToAlpha2(feature.id);
	const continentCode = continentOverrides[feature.id] ?? continentByAlpha2[alpha2]?.continent;
	if (!continentCode || continentCode === 'AN') continue; // not every code resolves; skip rather than guess
	if (!byContinent.has(continentCode)) byContinent.set(continentCode, []);
	byContinent.get(continentCode).push(feature);
}

const continentFeatures = [];
for (const [code, membersOfContinent] of byContinent) {
	const dissolveOutput = await mapshaper.applyCommands(
		'-i input.geojson -dissolve -o output.geojson geojson-type=FeatureCollection',
		{
			'input.geojson': JSON.stringify({ type: 'FeatureCollection', features: membersOfContinent })
		}
	);
	const dissolved = JSON.parse(dissolveOutput['output.geojson']);
	continentFeatures.push({
		type: 'Feature',
		id: code,
		properties: { id: code, name: CONTINENT_NAMES[code], kind: 'continent' },
		geometry: dissolved.features[0].geometry
	});
}
continentFeatures.push({
	type: 'Feature',
	id: 'AN',
	properties: { id: 'AN', name: CONTINENT_NAMES.AN, kind: 'continent' },
	geometry: antarcticaContinentGeometry
});

// Scotland and Wales (see the file-level comment) merge into
// countries.geojson only, after the continent dissolve above.
const ukNations = JSON.parse(
	readFileSync(join(repoRoot, 'scripts', 'data', 'uk-nations.geojson'), 'utf8')
);
for (const feature of ukNations.features) {
	countryFeatures.push({
		type: 'Feature',
		id: feature.properties.id,
		properties: { ...feature.properties, kind: 'country' },
		geometry: feature.geometry
	});
}

async function simplifyAndWrite(features, fileName, label) {
	const collection = { type: 'FeatureCollection', features };
	const simplifyOutput = await mapshaper.applyCommands(
		'-i input.geojson -simplify 10% keep-shapes -o output.geojson',
		{ 'input.geojson': JSON.stringify(collection) }
	);
	const simplified = JSON.parse(simplifyOutput['output.geojson']);
	mkdirSync(outputDir, { recursive: true });
	const outputPath = join(outputDir, fileName);
	writeFileSync(outputPath, JSON.stringify(simplified));
	console.log(`Wrote ${outputPath} (${simplified.features.length} ${label})`);
}

await simplifyAndWrite(countryFeatures, 'countries.geojson', 'countries');
await simplifyAndWrite(continentFeatures, 'continents.geojson', 'continents');

// Seas, oceans and lakes (see the file-level comment) need no
// transformation of their own -- already plain, already-named polygons --
// just the same trim-to-feature-shape and simplify pass as everything else.
function toTrimmedFeature(sourceFeature) {
	return {
		type: 'Feature',
		id: sourceFeature.properties.id,
		properties: sourceFeature.properties,
		geometry: sourceFeature.geometry
	};
}

const seasOceans = JSON.parse(
	readFileSync(join(repoRoot, 'scripts', 'data', 'seas-oceans.geojson'), 'utf8')
);
await simplifyAndWrite(
	seasOceans.features.map(toTrimmedFeature),
	'seas-oceans.geojson',
	'seas/oceans'
);

const lakes = JSON.parse(readFileSync(join(repoRoot, 'scripts', 'data', 'lakes.geojson'), 'utf8'));
await simplifyAndWrite(lakes.features.map(toTrimmedFeature), 'lakes.geojson', 'lakes');
