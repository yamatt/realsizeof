<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import {
		Map,
		addProtocol,
		removeProtocol,
		setWorkerUrl,
		type StyleSpecification
	} from 'maplibre-gl';
	import { Protocol } from 'pmtiles';
	import { asset } from '$app/paths';
	import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	import 'maplibre-gl/dist/maplibre-gl.css';

	setWorkerUrl(maplibreWorkerUrl);

	let container: HTMLDivElement;
	let map: Map | undefined;
	let protocol: Protocol | undefined;

	// Self-built, self-hosted basemap (PLAN.md §5): a single static PMTiles
	// file containing a low-zoom (0-4) land layer derived from OSM data via
	// @geo-maps, served from this same origin -- no third-party tile server
	// or runtime request leaves the browser for map scenery.
	const style: StyleSpecification = {
		version: 8,
		sources: {
			land: {
				type: 'vector',
				url: `pmtiles://${asset('basemap.pmtiles')}`
			}
		},
		layers: [
			{
				id: 'ocean',
				type: 'background',
				paint: { 'background-color': '#aad3df' }
			},
			{
				id: 'land',
				type: 'fill',
				source: 'land',
				'source-layer': 'land',
				paint: { 'fill-color': '#e8e4d8' }
			}
		]
	};

	// Milestone 3 proof-of-path: one hardcoded placed region, to confirm the
	// country-shape data (PLAN.md §6a, built by scripts/build-regions.mjs)
	// renders correctly end to end before search (milestone 4) or dragging
	// (milestone 5) are built on top of it. The colour is a placeholder --
	// picking one at random per placement is milestone 4's job.
	const placeholderRegionId = 'JPN';
	const placeholderRegionColor = '#e07a5f';

	onMount(() => {
		protocol = new Protocol();
		addProtocol('pmtiles', protocol.tile);

		map = new Map({
			container,
			style,
			center: [0, 20],
			zoom: 1.5,
			attributionControl: false
		});

		map.on('load', async () => {
			const response = await fetch(asset('regions/countries.geojson'));
			const countries = await response.json();
			const region = countries.features.find(
				(feature: { properties: { id: string } }) => feature.properties.id === placeholderRegionId
			);
			if (!region || !map) return;

			map.addSource('placed-regions', { type: 'geojson', data: region });
			map.addLayer({
				id: 'placed-regions',
				type: 'fill',
				source: 'placed-regions',
				paint: { 'fill-color': placeholderRegionColor, 'fill-opacity': 0.85 }
			});
		});
	});

	onDestroy(() => {
		map?.remove();
		removeProtocol('pmtiles');
	});
</script>

<div bind:this={container} class="world-map"></div>

<style>
	.world-map {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
	}
</style>
