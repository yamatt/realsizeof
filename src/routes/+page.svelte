<script lang="ts">
	import { onMount } from 'svelte';
	import WorldMap from '#lib/WorldMap.svelte';
	import SearchBox from '#lib/SearchBox.svelte';
	import RegionList from '#lib/RegionList.svelte';
	import {
		loadCountries,
		createPlacement,
		restorePlacement,
		type RegionFeature,
		type Placement
	} from '#lib/regions.js';
	import { randomColor } from '#lib/palette.js';
	import { decodeState, encodeState, type SerializedViewport } from '#lib/urlState.js';

	// Read once, synchronously, during component init -- not inside onMount --
	// so it's available in time to seed WorldMap's `initialCenter`/`initialZoom`
	// props before WorldMap's own onMount creates the actual map (child
	// components mount before their parent's onMount runs, so deferring this
	// into +page.svelte's onMount would be too late). Guarded for SSR/
	// prerendering, where top-level script does run but `location` doesn't
	// exist (same reasoning as the onDestroy guard in WorldMap.svelte).
	const sharedState = typeof window !== 'undefined' ? decodeState(location.hash) : null;

	let regions = $state<RegionFeature[]>([]);
	let placements = $state<Placement[]>([]);
	let viewport = $state<SerializedViewport | undefined>(sharedState?.m);
	const initialCenter: GeoJSON.Position | undefined = sharedState?.m
		? [sharedState.m.x, sharedState.m.y]
		: undefined;
	const initialZoom: number | undefined = sharedState?.m?.z;

	// Gates writing to the URL (below) until the restore attempt above has
	// had its chance -- otherwise the very first reactive run, with
	// `placements` still empty (regions haven't loaded yet), would overwrite
	// a real shared link with an empty one before it's ever read.
	let restored = $state(false);

	onMount(async () => {
		regions = await loadCountries();
		if (sharedState) {
			placements = sharedState.p
				.map((entry) => {
					const region = regions.find((candidate) => candidate.properties.id === entry.i);
					return region
						? restorePlacement(crypto.randomUUID(), region, entry.c, [entry.x, entry.y], entry.r)
						: undefined; // stale/corrupted id in an old or hand-edited link: skip it
				})
				.filter((placement): placement is Placement => placement !== undefined);
		}
		restored = true;
	});

	function handleViewportChange(center: GeoJSON.Position, zoom: number) {
		viewport = { x: center[0], y: center[1], z: zoom };
	}

	// Keeps the address bar in sync with the live state (PLAN.md §3.9), so
	// copying the URL at any moment reproduces this exact view -- replaceState,
	// not pushState, so every drag/rotate/pan doesn't spam the back-button
	// history.
	$effect(() => {
		if (!restored) return;
		const hasContent = placements.length > 0 || viewport !== undefined;
		const url = hasContent
			? `#${encodeState(placements, viewport)}`
			: location.pathname + location.search;
		history.replaceState(null, '', url);
	});

	function handleSelect(region: RegionFeature) {
		// A region can be placed more than once -- e.g. to compare one copy
		// against another after dragging it elsewhere -- so the placement's
		// own id is generated fresh each time, distinct from the region's id,
		// rather than reusing/deduplicating on region.properties.id.
		placements = [...placements, createPlacement(crypto.randomUUID(), region, randomColor())];
	}

	function handleRemove(id: string) {
		placements = placements.filter((placement) => placement.id !== id);
	}

	// Drag (PLAN.md §4): only currentCenter changes -- homeCenter, the
	// reference position/latitude the region's true size is anchored to,
	// never does, however far or often it's dragged.
	function handleDrag(id: string, currentCenter: GeoJSON.Position) {
		placements = placements.map((placement) =>
			placement.id === id ? { ...placement, currentCenter } : placement
		);
	}

	function handleRotate(id: string, rotation: number) {
		placements = placements.map((placement) =>
			placement.id === id ? { ...placement, rotation } : placement
		);
	}
</script>

<WorldMap
	{placements}
	{initialCenter}
	{initialZoom}
	onRemove={handleRemove}
	onDrag={handleDrag}
	onRotate={handleRotate}
	onViewportChange={handleViewportChange}
/>
<SearchBox {regions} onSelect={handleSelect} />
<RegionList {placements} onRemove={handleRemove} />
