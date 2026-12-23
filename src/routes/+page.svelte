<script lang="ts">
	import { onMount } from 'svelte';
	import WorldMap from '#lib/WorldMap.svelte';
	import SearchBox from '#lib/SearchBox.svelte';
	import RegionList from '#lib/RegionList.svelte';
	import { loadCountries, type RegionFeature, type Placement } from '#lib/regions.js';
	import { randomColor } from '#lib/palette.js';

	let regions = $state<RegionFeature[]>([]);
	let placements = $state<Placement[]>([]);

	onMount(async () => {
		regions = await loadCountries();
	});

	function handleSelect(region: RegionFeature) {
		// A region can be placed more than once -- e.g. to compare one copy
		// against another after dragging it elsewhere (milestone 5) -- so the
		// placement's own id is generated fresh each time, distinct from the
		// region's id, rather than reusing/deduplicating on region.properties.id.
		placements = [...placements, { id: crypto.randomUUID(), region, color: randomColor() }];
	}

	function handleRemove(id: string) {
		placements = placements.filter((placement) => placement.id !== id);
	}
</script>

<WorldMap {placements} onRemove={handleRemove} />
<SearchBox {regions} onSelect={handleSelect} />
<RegionList {placements} onRemove={handleRemove} />
