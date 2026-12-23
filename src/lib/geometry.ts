// Geometry helpers shared by WorldMap.svelte (auto-pan-to-visible, hit
// testing) and projection.ts (the drag/scale-correction math) -- kept
// framework-agnostic and dependency-free so they're plain unit-testable
// functions, not DOM- or MapLibre-instance-bound logic.

export type NestedPosition = GeoJSON.Position | NestedPosition[];

export function mapPositions(
	coordinates: NestedPosition,
	fn: (position: GeoJSON.Position) => GeoJSON.Position
): NestedPosition {
	if (typeof coordinates[0] === 'number') {
		return fn(coordinates as GeoJSON.Position);
	}
	return (coordinates as NestedPosition[]).map((part) => mapPositions(part, fn));
}

// A strict 2-tuple, not the looser GeoJSON.Position (number[]): callers
// such as MapLibre's fitBounds() require exactly-2-element tuples, and
// this also lets destructuring below infer minLng/minLat/etc. as number.
export type Bounds = [[number, number], [number, number]];

// A geometry's lng/lat bounding box. Handles geometry that crosses the
// antimeridian (New Zealand, Fiji, Russia's Chukotka, ...): confirmed
// directly against New Zealand's own data, whose raw longitudes range from
// -176.89 to 178.54 -- read naively that's a ~355deg-wide box that overlaps
// almost any view, so a region there always looked "already visible" no
// matter where the camera actually was.
//
// Computed two ways -- raw, and with negative longitudes shifted by +360
// (wrapping them onto the other side of the antimeridian) -- and whichever
// is narrower is the real extent: an ordinary region's raw box is already
// its narrowest true width, while a dateline-crossing one's shifted box
// collapses from ~355deg down to its real size (New Zealand's: ~4.6deg).
// MapLibre accepts longitudes outside +-180 directly (as an unwrapped,
// continuous world position), so the shifted box can be used as-is for
// fitBounds and similar.
export function geometryBounds(geometry: GeoJSON.Geometry): Bounds | undefined {
	// All region data so far is Polygon/MultiPolygon (scripts/build-regions.mjs);
	// a GeometryCollection has no single coordinates tree to walk.
	if (geometry.type === 'GeometryCollection') return undefined;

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
	visit(geometry.coordinates);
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

// Normalizes a (possibly antimeridian-shifted, so >180 or <-180) longitude
// back into the standard -180..180 range -- needed wherever a bounds-derived
// value (e.g. a centroid) is used as an ordinary, storable lng/lat position
// rather than fed straight back into MapLibre's own >180-tolerant APIs.
export function normalizeLng(lng: number): number {
	return ((((lng + 180) % 360) + 360) % 360) - 180;
}

// The midpoint of a region's bounding box, used as its reference "centre"
// for both the auto-pan-to-visible check and the drag/scale-correction
// anchor -- not a true area-weighted centroid (which, for a multi-part
// shape like scattered islands, would need real polygon-area math), but a
// simple, consistent, and already antimeridian-safe stand-in for "where
// this shape visually is".
export function boundsCenter([[minLng, minLat], [maxLng, maxLat]]: Bounds): GeoJSON.Position {
	return [normalizeLng((minLng + maxLng) / 2), (minLat + maxLat) / 2];
}
