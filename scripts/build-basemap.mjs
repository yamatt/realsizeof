#!/usr/bin/env node
// Builds static/basemap.pmtiles: the self-hosted backdrop map (PLAN.md §5).
//
// Source data is `@geo-maps/earth-lands-1km`, a pre-built, pre-dissolved
// GeoJSON land layer derived from OpenStreetMap, picked over the originally
// planned `world-atlas` (a Natural Earth TopoJSON mirror) because that
// package's land/countries topology has an invalid, self-intersecting ring
// around the Arctic (Greenland/Canada/Scandinavia) present at every
// resolution it ships and in every tool that renders it (confirmed: it
// appears identically in raw, untiled GeoJSON, with no tippecanoe/pmtiles
// step involved at all, so it isn't a tiling or rendering bug). The 1km
// absolute-error variant is coarser than geo-maps' 100m/10m variants, but
// still far finer than a basemap only ever shown at zoom 0-4 needs.
//
// Zoom is capped at 4 (not the 6 originally planned): this layer is a
// generalized backdrop, not the source of a dragged region's precise
// outline, so extra tile detail at higher zoom buys nothing and roughly
// doubles the file for a difference invisible on screen.
//
// Requires on PATH: `tippecanoe` (vector tile generation) and `pmtiles`
// (the Go CLI from github.com/protomaps/go-pmtiles, for mbtiles -> pmtiles).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import landGeometry from '@geo-maps/earth-lands-1km/map.geo.json' with { type: 'json' };

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outputPath = join(repoRoot, 'static', 'basemap.pmtiles');
const maxZoom = 4;

const workDir = mkdtempSync(join(tmpdir(), 'basemap-'));
try {
	const land = {
		type: 'FeatureCollection',
		features: [{ type: 'Feature', properties: {}, geometry: landGeometry.geometries[0] }]
	};

	const geojsonPath = join(workDir, 'land.geojson');
	const mbtilesPath = join(workDir, 'land.mbtiles');
	writeFileSync(geojsonPath, JSON.stringify(land));

	execFileSync(
		'tippecanoe',
		[
			'-o',
			mbtilesPath,
			'-l',
			'land',
			`-z${maxZoom}`,
			'-Z0',
			'--coalesce-densest-as-needed',
			'--extend-zooms-if-still-dropping',
			'--no-feature-limit',
			'--no-tile-size-limit',
			'-f',
			geojsonPath
		],
		{ stdio: 'inherit' }
	);

	const pmtilesPath = join(workDir, 'land.pmtiles');
	execFileSync('pmtiles', ['convert', mbtilesPath, pmtilesPath], { stdio: 'inherit' });

	copyFileSync(pmtilesPath, outputPath);
	console.log(`Wrote ${outputPath}`);
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
