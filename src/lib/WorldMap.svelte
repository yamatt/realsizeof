<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import {
		Map,
		addProtocol,
		removeProtocol,
		setWorkerUrl,
		type GeoJSONSource,
		type StyleSpecification
	} from 'maplibre-gl';
	import { Protocol } from 'pmtiles';
	import { asset } from '$app/paths';
	import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import type { RegionFeature } from './regions';

	setWorkerUrl(maplibreWorkerUrl);

	let container: HTMLDivElement;
	let map: Map | undefined;
	let protocol: Protocol | undefined;
	let pendingPlacement: { region: RegionFeature; color: string } | undefined;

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

	// Places (replacing any previously placed region -- showing several at
	// once is milestone 6's job) a region's true shape, in the given colour,
	// at its true location. Safe to call before the map has finished loading;
	// the placement is applied as soon as it has.
	export function placeRegion(region: RegionFeature, color: string) {
		if (!map?.loaded()) {
			pendingPlacement = { region, color };
			return;
		}
		applyPlacement(region, color);
	}

	function applyPlacement(region: RegionFeature, color: string) {
		if (!map) return;
		const source = map.getSource('placed-regions') as GeoJSONSource | undefined;
		if (source) {
			source.setData(region);
		} else {
			map.addSource('placed-regions', { type: 'geojson', data: region });
			map.addLayer({
				id: 'placed-regions',
				type: 'fill',
				source: 'placed-regions',
				paint: { 'fill-color': color, 'fill-opacity': 0.85 }
			});
		}
		map.setPaintProperty('placed-regions', 'fill-color', color);
	}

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

		map.on('load', () => {
			if (pendingPlacement) {
				applyPlacement(pendingPlacement.region, pendingPlacement.color);
				pendingPlacement = undefined;
			}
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
