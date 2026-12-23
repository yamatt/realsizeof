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
// Each source feature carries only an ISO 3166-1 alpha-3 code (e.g. "JPN")
// and no name, so names are resolved here at build time via
// `i18n-iso-countries` and baked into the output -- the client only ever
// gets plain GeoJSON, never a country-name-lookup library of its own.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import countries from 'i18n-iso-countries';
import en from 'i18n-iso-countries/langs/en.json' with { type: 'json' };
import countryLand10km from '@geo-maps/countries-land-10km/map.geo.json' with { type: 'json' };
import countryLand1km from '@geo-maps/countries-land-1km/map.geo.json' with { type: 'json' };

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

const countriesGeoJSON = { type: 'FeatureCollection', features };

mkdirSync(outputDir, { recursive: true });
writeFileSync(outputPath, JSON.stringify(countriesGeoJSON));
console.log(`Wrote ${outputPath} (${features.length} countries)`);
