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
// slab rather than Antarctica's actual coastline. Both datasets hit the
// same underlying wall -- Web Mercator, which this whole app's rendering
// depends on, mathematically cannot represent latitudes past ~85.05deg,
// so the real pole-ward coastline can never be shown either way -- but
// Natural Earth's version still traces ~15,000 points of real coastal
// detail (peninsulas, inlets, islands) up to that same cutoff, confirmed
// by direct visual comparison, rather than fabricating a flat line.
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
	geometry: antarcticaFromNaturalEarth.geometry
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
