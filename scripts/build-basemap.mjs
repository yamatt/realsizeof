#!/usr/bin/env node
// Builds static/basemap.pmtiles: the self-hosted backdrop map (PLAN.md §5).
//
// Source data is Natural Earth's land polygons (via the `world-atlas` npm
// package, a pre-built TopoJSON mirror), which are purpose-built for small-
// scale/low-zoom world maps -- a better fit than raw OpenStreetMap data for
// a tool that only ever shows country/continent/ocean-scale comparisons,
// and small enough (under 1 MB of tiles) to commit straight into the repo.
//
// Requires on PATH: `tippecanoe` (vector tile generation) and `pmtiles`
// (the Go CLI from github.com/protomaps/go-pmtiles, for mbtiles -> pmtiles).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as topojson from 'topojson-client';
import landTopology from 'world-atlas/land-50m.json' with { type: 'json' };

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outputPath = join(repoRoot, 'static', 'basemap.pmtiles');
const maxZoom = 6;

const workDir = mkdtempSync(join(tmpdir(), 'basemap-'));
try {
	const [objectName] = Object.keys(landTopology.objects);
	const land = topojson.feature(landTopology, landTopology.objects[objectName]);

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
