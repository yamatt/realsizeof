<script lang="ts">
	import type { RegionFeature } from './regions';
	import { countryAliases } from './countryAliases';

	let {
		regions,
		onSelect
	}: {
		regions: RegionFeature[];
		onSelect: (region: RegionFeature) => void;
	} = $props();

	let query = $state('');
	let highlightedIndex = $state(0);
	let inputEl: HTMLInputElement | undefined;

	// Strips diacritics (so "Sao Tome" finds "São Tomé") before matching.
	// Doesn't help with a name that differs by more than accents (Turkey vs.
	// Türkiye) -- that's what countryAliases is for.
	function normalize(text: string): string {
		return text
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase();
	}

	const results = $derived.by(() => {
		const trimmed = normalize(query.trim());
		if (!trimmed) return [];
		return regions
			.filter((region) => {
				const aliases = countryAliases[region.properties.id] ?? [];
				return [region.properties.name, ...aliases].some((name) =>
					normalize(name).includes(trimmed)
				);
			})
			.slice(0, 8);
	});

	$effect(() => {
		// Reset the highlight whenever the result set changes, so it never
		// points past the end of a shorter list.
		results;
		highlightedIndex = 0;
	});

	function select(region: RegionFeature) {
		onSelect(region);
		query = '';
		inputEl?.focus();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (results.length === 0) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			highlightedIndex = (highlightedIndex + 1) % results.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			highlightedIndex = (highlightedIndex - 1 + results.length) % results.length;
		} else if (event.key === 'Enter') {
			event.preventDefault();
			select(results[highlightedIndex]);
		} else if (event.key === 'Escape') {
			query = '';
		}
	}
</script>

<div class="search">
	<input
		bind:this={inputEl}
		bind:value={query}
		type="text"
		placeholder="Search for a country, continent, sea, ocean or lake…"
		role="combobox"
		aria-expanded={results.length > 0}
		aria-controls="search-results"
		aria-autocomplete="list"
		onkeydown={handleKeydown}
	/>
	{#if results.length > 0}
		<ul id="search-results" role="listbox">
			{#each results as region, index (region.properties.id)}
				<li role="option" aria-selected={index === highlightedIndex}>
					<button
						type="button"
						class={{ highlighted: index === highlightedIndex }}
						onclick={() => select(region)}
					>
						{region.properties.name}
						{#if region.properties.kind !== 'country'}
							<span class="kind">{region.properties.kind}</span>
						{/if}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.search {
		position: fixed;
		top: 1rem;
		left: 1rem;
		/* Above the region list (z-index 1): on a narrow viewport the two
		   panels' horizontal space already overlaps, and a long region list
		   can grow tall enough to reach this height too -- the search box is
		   the one actively being typed into, so it should never end up
		   underneath and unclickable. */
		z-index: 2;
		width: min(20rem, calc(100vw - 2rem));
		font-family: system-ui, sans-serif;
	}

	input {
		width: 100%;
		box-sizing: border-box;
		padding: 0.6rem 0.8rem;
		font-size: 1rem;
		border: 1px solid #ccc;
		border-radius: 0.4rem;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
	}

	ul {
		list-style: none;
		margin: 0.3rem 0 0;
		padding: 0.25rem;
		background: white;
		border-radius: 0.4rem;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
		max-height: 16rem;
		overflow-y: auto;
	}

	li {
		margin: 0;
	}

	button {
		display: block;
		width: 100%;
		box-sizing: border-box;
		padding: 0.5rem 0.6rem;
		border: none;
		background: none;
		text-align: left;
		font-size: 0.95rem;
		border-radius: 0.3rem;
		cursor: pointer;
	}

	button.highlighted,
	button:hover {
		background: #eef2f7;
	}

	.kind {
		margin-left: 0.4rem;
		font-size: 0.75rem;
		color: #888;
		/* Country is the unlabelled default (it's the large majority of
		   results); every other kind carries its label, both to disambiguate
		   the rare name clash -- "Australia" the country vs.
		   "Australia/Oceania" the continent -- and, now that seas, oceans
		   and lakes are also searchable, to make clear which kind of thing
		   a given result actually is. */
	}
</style>
