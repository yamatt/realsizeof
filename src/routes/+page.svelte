<script lang="ts">
	import { onMount } from 'svelte';
	import WorldMap from '#lib/WorldMap.svelte';
	import SearchBox from '#lib/SearchBox.svelte';
	import { loadCountries, type RegionFeature } from '#lib/regions.js';
	import { randomColor } from '#lib/palette.js';

	let regions = $state<RegionFeature[]>([]);
	let worldMap: ReturnType<typeof WorldMap> | undefined;

	onMount(async () => {
		regions = await loadCountries();
	});

	function handleSelect(region: RegionFeature) {
		worldMap?.placeRegion(region, randomColor());
	}
</script>

<WorldMap bind:this={worldMap} />
<SearchBox {regions} onSelect={handleSelect} />
