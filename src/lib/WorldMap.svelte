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
	import { geometryBounds } from './geometry';
	import { repositionGeometry, toMercator, fromMercator, type MercatorPoint } from './projection';

	setWorkerUrl(maplibreWorkerUrl);

	let {
		placements,
		onRemove,
		onDrag
	}: {
		placements: Placement[];
		onRemove: (id: string) => void;
		onDrag: (id: string, currentCenter: GeoJSON.Position) => void;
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
	// own colour, via a data-driven paint expression. The rendered geometry
	// is always put through repositionGeometry (PLAN.md §4) rather than the
	// region's raw home geometry -- for a placement that hasn't been dragged,
	// homeCenter === currentCenter, which is an identity transform, so this
	// needs no special-casing for "not yet dragged".
	function toFeatureCollection(placements: Placement[]): GeoJSON.FeatureCollection {
		return {
			type: 'FeatureCollection',
			features: placements.map((placement) => ({
				...placement.region,
				geometry: repositionGeometry(
					placement.region.geometry,
					placement.homeCenter,
					placement.currentCenter
				),
				properties: {
					...placement.region.properties,
					placementId: placement.id,
					color: placement.color
				}
			}))
		};
	}

	// Newly-placed regions outside the current view are panned/zoomed into
	// view; previously-placed ones already on screen (or already checked)
	// are left where the user put the camera.
	let seenPlacementIds = new Set<string>();

	// Drag state (PLAN.md §4/milestone 5). Tracked in Mercator-projected
	// space, not raw lng/lat or screen pixels: Mercator XY is linear under
	// translation regardless of the map's current zoom/pan, so a pointer
	// delta computed this way (via unproject, which already accounts for
	// the live view) moves the shape exactly as far as the cursor moved,
	// and keeps working correctly even if the view changes mid-drag.
	//
	// `startPointerXY`/`startCenterXY` are captured once at mousedown so the
	// drag preserves wherever on the shape the user actually grabbed it --
	// the shape moves by the same delta as the cursor, it doesn't snap its
	// centre to the cursor on pickup.
	let dragState:
		| { placementId: string; startPointerXY: MercatorPoint; startCenterXY: MercatorPoint }
		| undefined;
	// Coalesces drag updates to at most one per animation frame (PLAN.md §4
	// performance requirements), rather than dispatching one on every raw
	// pointermove event.
	let pendingDragCenter: GeoJSON.Position | undefined;
	let dragFrameRequested = false;

	// Touch has no native double-click: confirmed directly that a real
	// double-tap does not fire MapLibre's own 'dblclick' map event (it only
	// drives that handler's internal double-tap-to-zoom, not the public
	// event), so double-tap-to-remove is detected explicitly here instead --
	// two touch taps landing on the same placement within this window.
	let lastTapPlacementId: string | undefined;
	let lastTapTime = 0;
	const DOUBLE_TAP_MS = 400;

	const emptyFeatureCollection: GeoJSON.FeatureCollection = {
		type: 'FeatureCollection',
		features: []
	};

	function endDrag(isTouch = false) {
		if (!dragState || !map) return;
		const { placementId } = dragState;
		const finalCenter = pendingDragCenter;
		dragState = undefined;
		pendingDragCenter = undefined;
		map.dragPan.enable();
		map.getCanvas().style.cursor = '';
		if (isTouch && !finalCenter) {
			const now = Date.now();
			if (lastTapPlacementId === placementId && now - lastTapTime < DOUBLE_TAP_MS) {
				lastTapPlacementId = undefined;
				onRemove(placementId);
				const remaining = placements.filter((placement) => placement.id !== placementId);
				(map.getSource('placed-regions') as GeoJSONSource | undefined)?.setData(
					toFeatureCollection(remaining)
				);
				(map.getSource('dragging-region') as GeoJSONSource | undefined)?.setData(
					emptyFeatureCollection
				);
				return;
			}
			lastTapPlacementId = placementId;
			lastTapTime = now;
		}
		// Mousedown/touchstart always moves the grabbed placement into 'dragging-region'
		// (see there), even for a plain click or the first click of a
		// double-click that never actually moves -- so this must always put
		// it back, not only when there was net movement (confirmed directly:
		// skipping this when finalCenter was unset left a double-clicked
		// placement stranded in 'dragging-region' and invisible to
		// placedRegionAt's 'placed-regions'-only query, silently breaking
		// removal). onDrag (committing a new position to the parent) is
		// still only called when something actually moved.
		if (finalCenter) onDrag(placementId, finalCenter);
		const settled = placements.map((placement) =>
			placement.id === placementId && finalCenter
				? { ...placement, currentCenter: finalCenter }
				: placement
		);
		(map.getSource('placed-regions') as GeoJSONSource | undefined)?.setData(
			toFeatureCollection(settled)
		);
		(map.getSource('dragging-region') as GeoJSONSource | undefined)?.setData(
			emptyFeatureCollection
		);
	}

	// Named, stable closures (not inline arrows) so the same reference can be
	// used for both map.on(...) and window.addEventListener(...) below, and
	// then actually removed again in onDestroy -- removeEventListener only
	// matches the exact function passed to addEventListener. Plain `endDrag`
	// can't be used directly as a DOM/MapLibre event handler any more: both
	// call a handler with the triggering event as its first argument, which
	// would otherwise land in endDrag's own `isTouch` parameter.
	function handleMouseUp() {
		endDrag(false);
	}
	function handleTouchEnd() {
		endDrag(true);
	}
	function handleTouchCancel() {
		// A cancelled touch (e.g. the OS interrupting it) isn't a deliberate
		// tap, so it shouldn't count toward double-tap-to-remove.
		endDrag(false);
	}

	function ensureVisible(region: Placement['region']) {
		if (!map) return;
		const bounds = geometryBounds(region.geometry);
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
			// A second source+layer holding only the one placement actively
			// being dragged (PLAN.md §4 performance requirements): setData()
			// retessellates everything in a source, so without this, updating
			// 'placed-regions' on every drag frame would retessellate every
			// OTHER placed region too, not just the one moving -- wasted work
			// that only grows with how many regions are on screen. Added on
			// top of 'placed-regions', so the dragged shape draws over other
			// placed regions while moving.
			//
			// In this project's own sandboxed/software-rendered (no real GPU)
			// test environment, measured drag-frame JS work (the transform +
			// this setData call) at 3-11ms regardless of this split -- a
			// software renderer here was the dominant cost, confirmed by the
			// same slowdown appearing when just panning or zooming with
			// nothing placed at all. This split is still worth keeping: it
			// scales correctly (cost per drag frame no longer grows with the
			// number of OTHER placed regions), which matters most on a real
			// but weaker device (older/integrated/mobile GPU) that this
			// sandboxed test environment can't represent.
			map.addSource('dragging-region', { type: 'geojson', data: emptyFeatureCollection });
			map.addLayer({
				id: 'dragging-region',
				type: 'fill',
				source: 'dragging-region',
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
				// Includes 'dragging-region' too, not just 'placed-regions':
				// defensive, since a placement can (briefly, or if some future
				// change reintroduces a gap like the one endDrag's own comment
				// describes) sit in the drag-only source instead.
				const hits = map!.queryRenderedFeatures(box, {
					layers: ['placed-regions', 'dragging-region']
				});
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

			// Single click-and-hold (or, on touch, a single-finger press, below)
			// starts a drag; double-click (above) is reserved for removal, so
			// this doesn't fire on the first click of a double-click (dragging
			// a few pixels before a dblclick's second click can land is an
			// accepted, minor edge case, not one worth extra complexity to
			// fully distinguish).
			function startDrag(placementId: string, point: { x: number; y: number }) {
				const placement = placements.find((candidate) => candidate.id === placementId);
				if (!placement) return;
				map!.dragPan.disable();
				map!.getCanvas().style.cursor = 'grabbing';
				const pointer = map!.unproject([point.x, point.y]);
				dragState = {
					placementId,
					startPointerXY: toMercator([pointer.lng, pointer.lat]),
					startCenterXY: toMercator(placement.currentCenter)
				};
				// Move the grabbed placement out of the shared source into the
				// drag-only one -- see the comment where 'dragging-region' is
				// created, above.
				const staticPlacements = placements.filter((candidate) => candidate.id !== placementId);
				(map!.getSource('placed-regions') as GeoJSONSource).setData(
					toFeatureCollection(staticPlacements)
				);
				(map!.getSource('dragging-region') as GeoJSONSource).setData(
					toFeatureCollection([placement])
				);
			}

			function updateDrag(point: { x: number; y: number }) {
				if (!dragState) return;
				const pointer = map!.unproject([point.x, point.y]);
				const pointerXY = toMercator([pointer.lng, pointer.lat]);
				pendingDragCenter = fromMercator({
					x: dragState.startCenterXY.x + (pointerXY.x - dragState.startPointerXY.x),
					y: dragState.startCenterXY.y + (pointerXY.y - dragState.startPointerXY.y)
				});
				if (dragFrameRequested) return;
				dragFrameRequested = true;
				// The per-frame hot path: only 'dragging-region' (a single
				// feature) is retessellated here, not the whole placements set --
				// onDrag (updating the parent's own placements state) is
				// deferred to drag end, in endDrag, not called per frame.
				requestAnimationFrame(() => {
					dragFrameRequested = false;
					if (!dragState || !pendingDragCenter || !map) return;
					const placement = placements.find((candidate) => candidate.id === dragState!.placementId);
					if (!placement) return;
					(map.getSource('dragging-region') as GeoJSONSource | undefined)?.setData(
						toFeatureCollection([{ ...placement, currentCenter: pendingDragCenter }])
					);
				});
			}

			map.on('mousedown', (event) => {
				const placementId = placedRegionAt(event.point);
				if (typeof placementId !== 'string') return;
				event.preventDefault(); // don't also start MapLibre's own map-drag-to-pan
				startDrag(placementId, event.point);
			});

			map.on('mousemove', (event) => {
				if (!dragState) {
					map!.getCanvas().style.cursor = placedRegionAt(event.point) ? 'pointer' : '';
					return;
				}
				updateDrag(event.point);
			});

			map.on('mouseup', handleMouseUp);

			// Touch: MapLibre dispatches touch interaction as its own
			// touchstart/touchmove/touchend/touchcancel events, never as the
			// mouse events above (confirmed in maplibre-gl's own types --
			// MapTouchEvent is a distinct event type from MapMouseEvent), so
			// without these, a phone or tablet could never drag a region at
			// all. Ignores any touch beyond the first, so a two-finger
			// pinch/rotate gesture is left to MapLibre's own default handling
			// rather than fighting a single-region drag for the same touch.
			map.on('touchstart', (event) => {
				if (event.points.length > 1) return;
				const placementId = placedRegionAt(event.point);
				if (typeof placementId !== 'string') return;
				// Per MapTouchEvent's own docs, this is what suppresses
				// MapLibre's default touchstart behaviour (map-drag-to-pan,
				// two-finger zoom/rotate) for the rest of this touch, the
				// touch equivalent of disabling dragPan for mousedown above.
				event.preventDefault();
				startDrag(placementId, event.point);
			});

			map.on('touchmove', (event) => {
				if (!dragState) return;
				if (event.points.length > 1) {
					// A second finger joined mid-drag: let native pinch/rotate
					// take over rather than fighting it with a region drag.
					endDrag();
					return;
				}
				event.preventDefault();
				updateDrag(event.point);
			});

			map.on('touchend', handleTouchEnd);
			map.on('touchcancel', handleTouchCancel);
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

		// Catches a drag release outside the map canvas (e.g. a fast drag
		// that ends past the map's edge) -- map.on('mouseup'/'touchend'/
		// 'touchcancel', ...) alone only fires for a release within the
		// canvas itself.
		window.addEventListener('mouseup', handleMouseUp);
		window.addEventListener('touchend', handleTouchEnd);
		window.addEventListener('touchcancel', handleTouchCancel);
	});

	onDestroy(() => {
		// onDestroy, unlike onMount, also runs during SSR/prerendering
		// cleanup (confirmed directly -- the build crashed here with
		// "window is not defined" before this guard was added), where there
		// is no window and onMount above never ran to add the listener.
		if (typeof window !== 'undefined') {
			window.removeEventListener('mouseup', handleMouseUp);
			window.removeEventListener('touchend', handleTouchEnd);
			window.removeEventListener('touchcancel', handleTouchCancel);
		}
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
