<script lang="ts">
	import { onMount } from 'svelte';
	import WorldMap from '#lib/WorldMap.svelte';
	import SearchBox from '#lib/SearchBox.svelte';
	import RegionList from '#lib/RegionList.svelte';
	import {
		loadCountries,
		createPlacement,
		type RegionFeature,
		type Placement
	} from '#lib/regions.js';
	import { randomColor } from '#lib/palette.js';

	let regions = $state<RegionFeature[]>([]);
	let placements = $state<Placement[]>([]);

	onMount(async () => {
		regions = await loadCountries();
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

<WorldMap {placements} onRemove={handleRemove} onDrag={handleDrag} onRotate={handleRotate} />
<SearchBox {regions} onSelect={handleSelect} />
<RegionList {placements} onRemove={handleRemove} />
