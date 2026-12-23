<script lang="ts">
	import type { Placement } from './regions';

	let {
		placements,
		onRemove
	}: {
		placements: Placement[];
		onRemove: (id: string) => void;
	} = $props();

	// With exactly one region there's nothing to disambiguate -- the map
	// itself (and double-clicking it to remove) is enough, so the panel
	// stays out of the way entirely rather than showing a one-item list.
	let expanded = $state(true);
</script>

{#if placements.length > 1}
	<div class="region-panel">
		<button
			type="button"
			class="toggle"
			aria-expanded={expanded}
			aria-controls="region-list"
			onclick={() => (expanded = !expanded)}
		>
			<span>{placements.length} regions</span>
			<span class={['chevron', { collapsed: !expanded }]}>&#9662;</span>
		</button>
		{#if expanded}
			<ul id="region-list">
				{#each placements as placement (placement.id)}
					<li>
						<span class="swatch" style:background-color={placement.color}></span>
						<span class="name">{placement.region.properties.name}</span>
						<button
							type="button"
							aria-label={`Remove ${placement.region.properties.name}`}
							onclick={() => onRemove(placement.id)}
						>
							&times;
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.region-panel {
		position: fixed;
		/* Bottom-right, not top: the search box sits top-left, and on a narrow
		   (mobile) viewport the two panels are each wide enough that top-right
		   would overlap it. Anchoring by `bottom` (not `top`) and capping
		   `max-height` to the space above that anchor means a long list grows
		   upward and then scrolls internally, instead of running off either
		   edge of the screen. */
		bottom: 1rem;
		right: 1rem;
		z-index: 1;
		width: min(16rem, calc(100vw - 2rem));
		max-height: calc(100vh - 2rem);
		overflow-y: auto;
		background: white;
		border-radius: 0.4rem;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
		font-family: system-ui, sans-serif;
	}

	.toggle {
		/* Stays put while a long list scrolls beneath it (the panel itself,
		   not just the list, is the scroll container -- see .region-panel). */
		position: sticky;
		top: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		box-sizing: border-box;
		padding: 0.6rem 0.8rem;
		border: none;
		background: white;
		font-size: 0.95rem;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}

	.chevron {
		transition: transform 0.15s ease;
	}

	.chevron.collapsed {
		transform: rotate(-90deg);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0 0.4rem 0.4rem;
	}

	li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4rem 0.5rem;
	}

	.swatch {
		flex-shrink: 0;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
	}

	.name {
		flex: 1;
		font-size: 0.9rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li button {
		flex-shrink: 0;
		width: 1.6rem;
		height: 1.6rem;
		border: none;
		border-radius: 0.3rem;
		background: none;
		font-size: 1.1rem;
		line-height: 1;
		cursor: pointer;
		color: #666;
	}

	li button:hover {
		background: #eef2f7;
		color: #000;
	}
</style>
