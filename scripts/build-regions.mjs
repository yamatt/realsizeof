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
// silhouette dragged around a zoom 0-6 map needs -- the 1km variant is over
// 20x the size for a difference that isn't visible on screen.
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
import countryLand from '@geo-maps/countries-land-10km/map.geo.json' with { type: 'json' };

countries.registerLocale(en);

// Not a standard ISO 3166-1 code (Kosovo has none allocated), but it's the
// de facto code this dataset -- and most others -- use for it.
const nameOverrides = { XKX: 'Kosovo' };

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDir = join(repoRoot, 'static', 'regions');
const outputPath = join(outputDir, 'countries.geojson');

const features = countryLand.features.map((feature) => {
	const id = feature.properties.A3;
	const name = nameOverrides[id] ?? countries.getName(id, 'en');
	if (!name) {
		throw new Error(`No name found for country code "${id}"`);
	}
	return {
		type: 'Feature',
		id,
		properties: { id, name, kind: 'country' },
		geometry: feature.geometry
	};
});

const countriesGeoJSON = { type: 'FeatureCollection', features };

mkdirSync(outputDir, { recursive: true });
writeFileSync(outputPath, JSON.stringify(countriesGeoJSON));
console.log(`Wrote ${outputPath} (${features.length} countries)`);
