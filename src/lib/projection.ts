// The actual "true size" mechanic (PLAN.md §4): Web Mercator inflates a
// shape's apparent size by roughly 1/cos(latitude) relative to the equator.
// Dragging a region to a new latitude rescales its *already-projected*
// shape by the ratio of scale factors between its home latitude and its
// new one -- not a fresh equal-area reprojection, which would deform the
// shape in ways that don't read as "I moved this here" (see PLAN.md §4).
//
// Kept framework-agnostic (no maplibre-gl or DOM dependency) specifically
// so this -- "the hard technical part" -- is a small set of pure functions
// with direct unit tests, independent of any rendered map.

import { type NestedPosition, mapPositions } from './geometry';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Web Mercator's y coordinate is undefined at the poles (cos(lat) -> 0
// there, so the scale-correction factor below would blow up to Infinity).
// Clamped a touch inside +-90, matching the ~85.05deg bound the projection
// itself is conventionally limited to (it's also MapLibre's own default
// max-pitch-adjacent latitude limit) -- dragging a region toward a pole
// degrades to an extreme but finite scale, not NaN/Infinity.
const MAX_LAT = 85.051129;

function clampLat(lat: number): number {
	return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
}

export interface MercatorPoint {
	x: number;
	y: number;
}

// Normalized Web Mercator: x,y each in [0,1] over the whole world, (0,0) at
// the northwest corner. Reimplemented here rather than imported from
// maplibre-gl's own MercatorCoordinate so this module stays dependency-free
// and trivially testable; the formulas are the standard, textbook ones
// (and the same ones any Mercator-speaking map library uses internally).
export function toMercator([lng, lat]: GeoJSON.Position): MercatorPoint {
	const x = (lng + 180) / 360;
	const latRad = clampLat(lat) * DEG2RAD;
	const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + latRad / 2)) / (2 * Math.PI);
	return { x, y };
}

export function fromMercator({ x, y }: MercatorPoint): GeoJSON.Position {
	const lng = x * 360 - 180;
	const lat = (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 2) * RAD2DEG;
	return [lng, lat];
}

// The ratio needed to make a shape native to `homeLat` look true-sized when
// shown at `currentLat` instead, on a Mercator-projected map: >1 means it
// should appear larger there than it does at home (e.g. moving toward a
// pole), <1 means smaller (e.g. moving toward the equator).
export function scaleCorrectionFactor(homeLat: number, currentLat: number): number {
	return Math.cos(clampLat(homeLat) * DEG2RAD) / Math.cos(clampLat(currentLat) * DEG2RAD);
}

// Repositions and latitude-corrects a region's home geometry so it appears
// centred at `currentCenter` instead of `homeCenter`, scaled to still
// represent its true relative size there. Operates in Mercator-projected
// space, not raw lng/lat degrees -- translating/scaling in degree-space
// directly would itself be a different, less correct transform, since
// Mercator's y axis isn't linear in latitude.
export function repositionGeometry<G extends GeoJSON.Geometry>(
	geometry: G,
	homeCenter: GeoJSON.Position,
	currentCenter: GeoJSON.Position
): G {
	// Not produced by this app's data (scripts/build-regions.mjs only emits
	// Polygon/MultiPolygon); left untouched rather than guessing at a
	// per-member transform for a GeometryCollection.
	if (geometry.type === 'GeometryCollection') return geometry;

	const scale = scaleCorrectionFactor(homeCenter[1], currentCenter[1]);
	const homeXY = toMercator(homeCenter);
	const targetXY = toMercator(currentCenter);
	const coordinates = mapPositions(geometry.coordinates as NestedPosition, (position) => {
		const xy = toMercator(position);
		return fromMercator({
			x: targetXY.x + (xy.x - homeXY.x) * scale,
			y: targetXY.y + (xy.y - homeXY.y) * scale
		});
	});
	return { ...geometry, coordinates } as G;
}

// Spins a region's geometry in place around `center`, purely cosmetic (it
// doesn't touch the geometry's size, so it can't throw off the true-size
// comparison repositionGeometry already produces) -- for lining a shape's
// long axis up against another's, e.g. laying Japan along the UK-to-Spain
// span. Composed *after* repositionGeometry: the caller rotates the already
// home-to-current-repositioned shape around its (already-moved) current
// centre, not the raw home geometry.
//
// Works in Mercator-projected space, not raw lng/lat degrees, for the same
// reason repositionGeometry does: a flat rotation in degree-space wouldn't
// match what's actually drawn on screen, since Mercator's y axis isn't
// linear in latitude.
export function rotateGeometry<G extends GeoJSON.Geometry>(
	geometry: G,
	center: GeoJSON.Position,
	degrees: number
): G {
	if (geometry.type === 'GeometryCollection') return geometry;
	if (degrees === 0) return geometry;

	const angle = degrees * DEG2RAD;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const centerXY = toMercator(center);
	const coordinates = mapPositions(geometry.coordinates as NestedPosition, (position) => {
		const xy = toMercator(position);
		const dx = xy.x - centerXY.x;
		const dy = xy.y - centerXY.y;
		return fromMercator({
			x: centerXY.x + dx * cos - dy * sin,
			y: centerXY.y + dx * sin + dy * cos
		});
	});
	return { ...geometry, coordinates } as G;
}
