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
	import type { Placement } from './regions';

	setWorkerUrl(maplibreWorkerUrl);

	let {
		placements,
		onRemove
	}: {
		placements: Placement[];
		onRemove: (id: string) => void;
	} = $props();

	let container: HTMLDivElement;
	let map: Map | undefined;
	let protocol: Protocol | undefined;
	let mapReady = $state(false);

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

	// One feature per placement, each carrying its placement id and colour so
	// a single source/layer pair can render all of them at once, each in its
	// own colour, via a data-driven paint expression.
	function toFeatureCollection(placements: Placement[]): GeoJSON.FeatureCollection {
		return {
			type: 'FeatureCollection',
			features: placements.map((placement) => ({
				...placement.region,
				properties: {
					...placement.region.properties,
					placementId: placement.id,
					color: placement.color
				}
			}))
		};
	}

	// A region's lng/lat bounding box. Handles geometry that crosses the
	// antimeridian (New Zealand, Fiji, Russia's Chukotka, ...): confirmed
	// directly against New Zealand's own data, whose raw longitudes range
	// from -176.89 to 178.54 -- read naively that's a ~355deg-wide box that
	// overlaps almost any view, so a region there always looked "already
	// visible" no matter where the camera actually was.
	//
	// Computed two ways -- raw, and with negative longitudes shifted by
	// +360 (wrapping them onto the other side of the antimeridian) -- and
	// whichever is narrower is the real extent: an ordinary region's raw
	// box is already its narrowest true width, while a dateline-crossing
	// one's shifted box collapses from ~355deg down to its real size (here,
	// ~4.6deg). MapLibre accepts longitudes outside +-180 directly (as an
	// unwrapped, continuous world position), so the shifted box can be used
	// as-is for both the visibility check and fitBounds below.
	type NestedPosition = GeoJSON.Position | NestedPosition[];

	function regionBounds(
		region: Placement['region']
	): [[number, number], [number, number]] | undefined {
		// All region data so far is Polygon/MultiPolygon (scripts/build-regions.mjs);
		// a GeometryCollection has no single coordinates tree to walk.
		if (region.geometry.type === 'GeometryCollection') return undefined;

		let minLng = Infinity;
		let minLat = Infinity;
		let maxLng = -Infinity;
		let maxLat = -Infinity;
		let minShiftedLng = Infinity;
		let maxShiftedLng = -Infinity;
		function visit(coordinates: NestedPosition): void {
			if (typeof coordinates[0] === 'number') {
				const [lng, lat] = coordinates as GeoJSON.Position;
				const shiftedLng = lng < 0 ? lng + 360 : lng;
				if (lng < minLng) minLng = lng;
				if (lng > maxLng) maxLng = lng;
				if (shiftedLng < minShiftedLng) minShiftedLng = shiftedLng;
				if (shiftedLng > maxShiftedLng) maxShiftedLng = shiftedLng;
				if (lat < minLat) minLat = lat;
				if (lat > maxLat) maxLat = lat;
			} else {
				for (const part of coordinates as NestedPosition[]) visit(part);
			}
		}
		visit(region.geometry.coordinates);
		if (!isFinite(minLng)) return undefined;
		const useShifted = maxShiftedLng - minShiftedLng < maxLng - minLng;
		return useShifted
			? [
					[minShiftedLng, minLat],
					[maxShiftedLng, maxLat]
				]
			: [
					[minLng, minLat],
					[maxLng, maxLat]
				];
	}

	// Newly-placed regions outside the current view are panned/zoomed into
	// view; previously-placed ones already on screen (or already checked)
	// are left where the user put the camera.
	let seenPlacementIds = new Set<string>();

	function ensureVisible(region: Placement['region']) {
		if (!map) return;
		const bounds = regionBounds(region);
		if (!bounds) return;
		const [[minLng, minLat], [maxLng, maxLat]] = bounds;
		const view = map.getBounds();
		const isVisible =
			maxLng >= view.getWest() &&
			minLng <= view.getEast() &&
			maxLat >= view.getSouth() &&
			minLat <= view.getNorth();
		if (isVisible) return;
		// Capped at the current zoom so a small region doesn't also zoom in
		// tight -- only zooms out, from fitBounds's own fit, if the region
		// needs more space than the current view already has.
		map.fitBounds(bounds, { padding: 60, maxZoom: map.getZoom(), duration: 800 });
	}

	$effect(() => {
		if (!mapReady || !map) return;
		const data = toFeatureCollection(placements);
		const source = map.getSource('placed-regions') as GeoJSONSource | undefined;
		if (source) {
			source.setData(data);
		} else {
			map.addSource('placed-regions', { type: 'geojson', data });
			map.addLayer({
				id: 'placed-regions',
				type: 'fill',
				source: 'placed-regions',
				paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.85 }
			});
			// Double-click, not a single click: a single click on a placed
			// region is reserved for starting a drag (PLAN.md §3.3/milestone 5).
			//
			// Hit-tests a small box around the click, not the exact point: an
			// exact-pixel queryRenderedFeatures() point query can miss a fill
			// it's visibly inside (confirmed directly -- same point, same
			// render, a 1px query misses while a ~20px box around it hits),
			// and even where it doesn't, a bare point is a poor target for a
			// thin or small country's shape on a touch screen.
			//
			// When the box catches fragments of more than one placed region
			// (two placed close together, or near a border), picks whichever
			// one covers the most of the box -- sampled by testing a small
			// grid of points against each candidate's actual shape, in lng/lat
			// (queryRenderedFeatures's geometry is WGS84, not screen pixels,
			// so a feature's own coordinates can't be compared by on-screen
			// area directly: at world scale a tiny on-screen sliver of a huge
			// country would otherwise always beat a small country shown at
			// full size). Grid-sampling the box and testing membership in
			// lng/lat avoids needing real polygon-clipping math.
			const hitTolerancePx = 8;
			const sampleGridSize = 5;
			function placedRegionAt(point: { x: number; y: number }) {
				const box: [[number, number], [number, number]] = [
					[point.x - hitTolerancePx, point.y - hitTolerancePx],
					[point.x + hitTolerancePx, point.y + hitTolerancePx]
				];
				const hits = map!.queryRenderedFeatures(box, { layers: ['placed-regions'] });
				if (hits.length === 0) return undefined;
				if (hits.length === 1) return hits[0].properties?.placementId;

				const votesByPlacementId: Record<string, number> = {};
				for (let row = 0; row < sampleGridSize; row++) {
					for (let col = 0; col < sampleGridSize; col++) {
						const sample = map!.unproject([
							point.x - hitTolerancePx + (col / (sampleGridSize - 1)) * hitTolerancePx * 2,
							point.y - hitTolerancePx + (row / (sampleGridSize - 1)) * hitTolerancePx * 2
						]);
						for (const hit of hits) {
							const id = hit.properties?.placementId;
							if (typeof id === 'string' && pointInFeature([sample.lng, sample.lat], hit)) {
								votesByPlacementId[id] = (votesByPlacementId[id] ?? 0) + 1;
							}
						}
					}
				}
				let winner: string | undefined;
				let winnerVotes = 0;
				for (const [id, votes] of Object.entries(votesByPlacementId)) {
					if (votes > winnerVotes) {
						winner = id;
						winnerVotes = votes;
					}
				}
				return winner ?? hits[0].properties?.placementId;
			}

			function pointInFeature(point: [number, number], feature: GeoJSON.Feature): boolean {
				const geometry = feature.geometry;
				const polygons =
					geometry.type === 'Polygon'
						? [geometry.coordinates]
						: geometry.type === 'MultiPolygon'
							? geometry.coordinates
							: [];
				return polygons.some((rings) => pointInPolygonRings(point, rings));
			}

			// Even-odd rule across all rings: inside the outer ring and not
			// inside any hole.
			function pointInPolygonRings(point: [number, number], rings: number[][][]): boolean {
				let inside = false;
				for (const ring of rings) {
					if (pointInRing(point, ring)) inside = !inside;
				}
				return inside;
			}

			// Standard ray-casting point-in-polygon test.
			function pointInRing(point: [number, number], ring: number[][]): boolean {
				const [x, y] = point;
				let inside = false;
				for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
					const [xi, yi] = ring[i];
					const [xj, yj] = ring[j];
					const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
					if (intersects) inside = !inside;
				}
				return inside;
			}

			map.on('dblclick', (event) => {
				const placementId = placedRegionAt(event.point);
				if (typeof placementId === 'string') {
					event.preventDefault(); // don't also zoom in, MapLibre's default dblclick behaviour
					onRemove(placementId);
				}
			});
			map.on('mousemove', (event) => {
				map!.getCanvas().style.cursor = placedRegionAt(event.point) ? 'pointer' : '';
			});
		}

		for (const placement of placements) {
			if (!seenPlacementIds.has(placement.id)) {
				ensureVisible(placement.region);
			}
		}
		seenPlacementIds = new Set(placements.map((placement) => placement.id));
	});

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
			mapReady = true;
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
