#!/usr/bin/env node
// Builds static/basemap.pmtiles: the self-hosted backdrop map (PLAN.md §5).
//
// Source data is `@geo-maps/earth-lands-10km`, a pre-built, pre-dissolved
// GeoJSON land layer derived from OpenStreetMap, picked over the originally
// planned `world-atlas` (a Natural Earth TopoJSON mirror) because that
// package's land/countries topology has an invalid, self-intersecting ring
// around the Arctic (Greenland/Canada/Scandinavia) present at every
// resolution it ships and in every tool that renders it (confirmed: it
// appears identically in raw, untiled GeoJSON, with no tippecanoe/pmtiles
// step involved at all, so it isn't a tiling or rendering bug).
//
// Originally built from the finer `-1km` variant (1,234,829 points); dropped
// to `-10km` (30,079 points -- about 97% fewer) once the finer resolution
// turned out to buy nothing visible: compared directly, screenshot by
// screenshot, against the real rendered app, both the default world view and
// a scroll-zoomed-in Mediterranean/Black Sea view (the detailed coastline
// that would show a difference first, if there were one) came out visually
// indistinguishable. Confirms the same "no detail past what's visible buys
// anything" reasoning already applied to the zoom cap below, and to
// countries' own 10km-first resolution choice (§6a) -- this basemap is only
// ever a generalized backdrop, not the source of a dragged region's precise
// outline. The practical payoff: local `tippecanoe` time for this step fell
// from ~6 minutes to well under a second, and the output file from ~4.8 MB
// to ~330 KB (smaller still once gzipped over HTTP) -- both measured
// directly, not estimated, since this step dominated the monthly data-
// refresh workflow's total run time.
//
// Zoom is capped at 4 (not the 6 originally planned): this layer is a
// generalized backdrop, not the source of a dragged region's precise
// outline, so extra tile detail at higher zoom buys nothing and roughly
// doubles the file for a difference invisible on screen.
//
// Requires on PATH: `tippecanoe` (vector tile generation) only. It writes
// PMTiles directly when the output path ends in `.pmtiles` (confirmed: a
// `.pmtiles` extension is enough, no separate flag needed), which removes
// what used to be a second step through the Go `pmtiles` CLI (github.com/
// protomaps/go-pmtiles) entirely -- that CLI's own `go install ...@latest`
// compiled from source on every run and was, after the resolution change
// above, the single largest remaining cost in the whole workflow (~64s out
// of what was by then only ~70s total).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import landGeometry from '@geo-maps/earth-lands-10km/map.geo.json' with { type: 'json' };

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
	const pmtilesPath = join(workDir, 'land.pmtiles');
	writeFileSync(geojsonPath, JSON.stringify(land));

	execFileSync(
		'tippecanoe',
		[
			'-o',
			pmtilesPath,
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

	copyFileSync(pmtilesPath, outputPath);
	console.log(`Wrote ${outputPath}`);
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
