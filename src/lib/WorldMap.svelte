<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { Map, type StyleSpecification } from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';

	let container: HTMLDivElement;
	let map: Map | undefined;

	// Placeholder style: no tile sources yet, so no network requests at all.
	// The self-built OSM-derived PMTiles basemap (PLAN.md §5) replaces this
	// once the tile-generation pipeline exists.
	const placeholderStyle: StyleSpecification = {
		version: 8,
		sources: {},
		layers: [
			{
				id: 'background',
				type: 'background',
				paint: { 'background-color': '#aad3df' }
			}
		]
	};

	onMount(() => {
		map = new Map({
			container,
			style: placeholderStyle,
			center: [0, 20],
			zoom: 1.5,
			attributionControl: false
		});
	});

	onDestroy(() => {
		map?.remove();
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
