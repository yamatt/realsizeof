import { describe, expect, it } from 'vitest';
import { boundsCenter, geometryBounds, normalizeLng } from './geometry';

function square(centerLng: number, centerLat: number, halfWidth: number): GeoJSON.Polygon {
	return {
		type: 'Polygon',
		coordinates: [
			[
				[centerLng - halfWidth, centerLat - halfWidth],
				[centerLng + halfWidth, centerLat - halfWidth],
				[centerLng + halfWidth, centerLat + halfWidth],
				[centerLng - halfWidth, centerLat + halfWidth],
				[centerLng - halfWidth, centerLat - halfWidth]
			]
		]
	};
}

describe('geometryBounds', () => {
	it('returns the plain min/max box for an ordinary shape', () => {
		const bounds = geometryBounds(square(10, 20, 5));
		expect(bounds).toEqual([
			[5, 15],
			[15, 25]
		]);
	});

	it('does not just widen to the antimeridian for a shape that merely spans the prime meridian', () => {
		// e.g. the UK: a few degrees either side of 0 deg longitude, nowhere
		// near 180 -- must not be "corrected" the same way New Zealand is.
		const bounds = geometryBounds(square(0, 50, 5));
		expect(bounds).toEqual([
			[-5, 45],
			[5, 55]
		]);
	});

	it('collapses an antimeridian-crossing shape to its real narrow width, not ~355deg', () => {
		// Modelled on New Zealand's real data: raw longitudes on both sides of
		// the dateline (e.g. 178.5 and -176.9), which a naive min/max would
		// read as a ~355deg-wide box spanning nearly the whole globe.
		const crossing: GeoJSON.Polygon = {
			type: 'Polygon',
			coordinates: [
				[
					[178.5, -40],
					[-176.9, -40],
					[-176.9, -35],
					[178.5, -35],
					[178.5, -40]
				]
			]
		};
		const bounds = geometryBounds(crossing);
		expect(bounds).not.toBeUndefined();
		const [[minLng, minLat], [maxLng, maxLat]] = bounds!;
		expect(maxLng - minLng).toBeCloseTo(4.6, 5);
		expect(minLat).toBe(-40);
		expect(maxLat).toBe(-35);
	});

	it('returns undefined for a GeometryCollection', () => {
		expect(geometryBounds({ type: 'GeometryCollection', geometries: [] })).toBeUndefined();
	});
});

describe('normalizeLng', () => {
	it('leaves an ordinary longitude unchanged', () => {
		expect(normalizeLng(30)).toBe(30);
		expect(normalizeLng(-120)).toBe(-120);
		expect(normalizeLng(0)).toBe(0);
	});

	it('wraps a value past 180 back onto the other side', () => {
		expect(normalizeLng(181)).toBeCloseTo(-179, 10);
	});

	it('wraps a value past -180 back onto the other side', () => {
		expect(normalizeLng(-181)).toBeCloseTo(179, 10);
	});
});

describe('boundsCenter', () => {
	it('is the plain midpoint for an ordinary box', () => {
		expect(
			boundsCenter([
				[0, 10],
				[20, 30]
			])
		).toEqual([10, 20]);
	});

	it('normalizes an antimeridian-shifted box back into -180..180', () => {
		// A shifted box representing a shape straddling the dateline, e.g.
		// 178deg to 184deg (184 standing in for -176deg on the other side).
		const [lng, lat] = boundsCenter([
			[178, -10],
			[184, 10]
		]);
		expect(lng).toBeCloseTo(-179, 10);
		expect(lat).toBe(0);
	});
});
