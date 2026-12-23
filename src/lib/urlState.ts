// Encodes/decodes the app's whole shareable state (PLAN.md §3.9) to/from a
// URL hash fragment -- deliberately the hash, not a query string: a
// fragment is never sent in the HTTP request itself (so it never reaches
// GitHub Pages' server/CDN logs), which is a small but real privacy win on
// top of being the one deliberate exception to "no persisted state" (§8).
//
// Kept pure/framework-agnostic (no DOM/window access) so it's directly
// unit-testable, same reasoning as projection.ts/geometry.ts.

export interface SerializedPlacement {
	i: string; // region id (e.g. a country's ISO3 code)
	c: string; // colour (hex)
	x: number; // currentCenter longitude
	y: number; // currentCenter latitude
	r: number; // rotation, degrees
}

export interface SerializedViewport {
	x: number; // centre longitude
	y: number; // centre latitude
	z: number; // zoom
}

export interface SerializedState {
	v: 1;
	p: SerializedPlacement[];
	m?: SerializedViewport;
}

const CURRENT_VERSION = 1;

// Rounding is purely to keep the URL shorter -- all well under what this
// app needs: ~11m at the equator for lng/lat, far finer than "is this
// country near the UK or near Spain" needs to distinguish.
function round(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

export function encodeState(
	placements: ReadonlyArray<{
		region: { properties: { id: string } };
		color: string;
		currentCenter: GeoJSON.Position;
		rotation: number;
	}>,
	viewport?: SerializedViewport
): string {
	const state: SerializedState = {
		v: CURRENT_VERSION,
		p: placements.map((placement) => ({
			i: placement.region.properties.id,
			c: placement.color,
			x: round(placement.currentCenter[0], 4),
			y: round(placement.currentCenter[1], 4),
			r: round(placement.rotation, 1)
		}))
	};
	if (viewport) {
		state.m = { x: round(viewport.x, 4), y: round(viewport.y, 4), z: round(viewport.z, 2) };
	}
	return encodeURIComponent(JSON.stringify(state));
}

// Never throws -- a missing, empty, hand-edited, corrupted, or
// older/newer-format hash all just mean "nothing to restore", rather than
// breaking the page. Each placement entry is also checked individually, so
// one bad entry doesn't discard the rest.
export function decodeState(hash: string): SerializedState | null {
	const trimmed = hash.replace(/^#/, '');
	if (!trimmed) return null;

	let parsed: unknown;
	try {
		parsed = JSON.parse(decodeURIComponent(trimmed));
	} catch {
		return null;
	}

	if (typeof parsed !== 'object' || parsed === null) return null;
	const candidate = parsed as Record<string, unknown>;
	if (candidate.v !== CURRENT_VERSION || !Array.isArray(candidate.p)) return null;

	const placements = candidate.p.filter((entry): entry is SerializedPlacement => {
		return (
			typeof entry === 'object' &&
			entry !== null &&
			typeof (entry as SerializedPlacement).i === 'string' &&
			typeof (entry as SerializedPlacement).c === 'string' &&
			typeof (entry as SerializedPlacement).x === 'number' &&
			typeof (entry as SerializedPlacement).y === 'number' &&
			typeof (entry as SerializedPlacement).r === 'number'
		);
	});

	let viewport: SerializedViewport | undefined;
	if (typeof candidate.m === 'object' && candidate.m !== null) {
		const m = candidate.m as SerializedViewport;
		if (typeof m.x === 'number' && typeof m.y === 'number' && typeof m.z === 'number') {
			viewport = { x: m.x, y: m.y, z: m.z };
		}
	}

	return { v: CURRENT_VERSION, p: placements, m: viewport };
}
