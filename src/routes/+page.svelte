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
		if (placements.some((placement) => placement.id === region.properties.id)) return;
		placements = [...placements, { id: region.properties.id, region, color: randomColor() }];
	}

	function handleRemove(id: string) {
		placements = placements.filter((placement) => placement.id !== id);
	}
</script>

<WorldMap {placements} onRemove={handleRemove} />
<SearchBox {regions} onSelect={handleSelect} />
<RegionList {placements} onRemove={handleRemove} />
