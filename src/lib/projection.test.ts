import { describe, expect, it } from 'vitest';
import { boundsCenter, geometryBounds } from './geometry';
import { fromMercator, repositionGeometry, scaleCorrectionFactor, toMercator } from './projection';

describe('toMercator / fromMercator', () => {
	it('maps (0, 0) to the centre of normalized Mercator space', () => {
		// Known reference value -- matches maplibre-gl's own documented
		// example for MercatorCoordinate.fromLngLat({lng: 0, lat: 0}).
		const { x, y } = toMercator([0, 0]);
		expect(x).toBeCloseTo(0.5, 10);
		expect(y).toBeCloseTo(0.5, 10);
	});

	it('round-trips ordinary coordinates', () => {
		for (const [lng, lat] of [
			[0, 0],
			[139.5, 35.7],
			[-74, 40.7],
			[-176.89, -52.59],
			[178.54, -34.41]
		] satisfies GeoJSON.Position[]) {
			const [outLng, outLat] = fromMercator(toMercator([lng, lat]));
			expect(outLng).toBeCloseTo(lng, 9);
			expect(outLat).toBeCloseTo(lat, 9);
		}
	});

	it('clamps latitude near the poles instead of producing NaN/Infinity', () => {
		const point = toMercator([0, 90]);
		expect(Number.isFinite(point.y)).toBe(true);
		const point2 = toMercator([0, -90]);
		expect(Number.isFinite(point2.y)).toBe(true);
	});
});

describe('scaleCorrectionFactor', () => {
	it('is 1 when the region has not moved latitude', () => {
		expect(scaleCorrectionFactor(0, 0)).toBeCloseTo(1, 10);
		expect(scaleCorrectionFactor(51.5, 51.5)).toBeCloseTo(1, 10);
	});

	it('matches the textbook Mercator scale factor at a known latitude', () => {
		// cos(0)/cos(60deg) = 1/0.5 = 2: moving a shape from the equator up to
		// 60deg should make it appear twice as large, matching how much
		// Mercator itself inflates things there.
		expect(scaleCorrectionFactor(0, 60)).toBeCloseTo(2, 6);
	});

	it('is the exact inverse when home and target latitude are swapped', () => {
		const there = scaleCorrectionFactor(10, 70);
		const back = scaleCorrectionFactor(70, 10);
		expect(there * back).toBeCloseTo(1, 9);
	});

	it('shrinks a region moved from a high latitude toward the equator', () => {
		// The Greenland-toward-the-equator case this whole mechanic exists for.
		expect(scaleCorrectionFactor(75, 0)).toBeLessThan(1);
	});

	it('grows a region moved from the equator toward a pole', () => {
		expect(scaleCorrectionFactor(0, 75)).toBeGreaterThan(1);
	});

	it('stays finite even right at the pole', () => {
		expect(Number.isFinite(scaleCorrectionFactor(0, 90))).toBe(true);
	});
});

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

function lngExtent(geometry: GeoJSON.Polygon): number {
	const lngs = geometry.coordinates[0].map(([lng]) => lng);
	return Math.max(...lngs) - Math.min(...lngs);
}

describe('repositionGeometry', () => {
	it('is the identity transform when the region has not moved', () => {
		const home = square(10, 20, 2);
		const result = repositionGeometry(home, [10, 20], [10, 20]);
		for (let i = 0; i < home.coordinates[0].length; i++) {
			expect(result.coordinates[0][i][0]).toBeCloseTo(home.coordinates[0][i][0], 6);
			expect(result.coordinates[0][i][1]).toBeCloseTo(home.coordinates[0][i][1], 6);
		}
	});

	it('moves the shape so its own centre lands on the target centre', () => {
		// Deliberately tiny (0.01deg half-width): Mercator's y axis is
		// nonlinear in latitude, so a *large* shape's degree-space bbox
		// midpoint after scaling isn't exactly the target latitude even
		// though the transform is correct -- confirmed separately that this
		// drift shrinks to ~1e-6deg at this size, which is what's actually
		// being checked here (the anchor point maps exactly), not an
		// unrelated approximation.
		const home = square(0, 0, 0.01);
		const target: GeoJSON.Position = [100, 40];
		const result = repositionGeometry(home, [0, 0], target);
		const bounds = geometryBounds(result)!;
		const [resultLng, resultLat] = boundsCenter(bounds);
		expect(resultLng).toBeCloseTo(target[0], 3);
		expect(resultLat).toBeCloseTo(target[1], 3);
	});

	it('makes a region larger when moved from the equator to a higher latitude', () => {
		const home = square(0, 0, 2);
		const movedNorth = repositionGeometry(home, [0, 0], [0, 60]);
		// cos(0)/cos(60) = 2, so its on-screen (Mercator-projected) longitude
		// extent should double -- longitude extent specifically, since that's
		// the axis Mercator keeps undistorted by latitude, making it a clean
		// way to check the scale factor independent of the y-axis's own
		// nonlinearity.
		expect(lngExtent(movedNorth)).toBeCloseTo(lngExtent(home) * 2, 3);
	});

	it('makes a region smaller when moved from a high latitude to the equator', () => {
		const home = square(0, 60, 2);
		const movedToEquator = repositionGeometry(home, [0, 60], [0, 0]);
		expect(lngExtent(movedToEquator)).toBeCloseTo(lngExtent(home) * 0.5, 3);
	});

	it('round-trips: moving a shape away and back restores it', () => {
		// Small half-width for the same reason as the centring test above --
		// this checks the transform's own invertibility, not how closely a
		// large shape's degree-space midpoint tracks its Mercator-space one.
		const home = square(-20, 10, 0.01);
		const moved = repositionGeometry(home, [-20, 10], [150, -30]);
		const movedBounds = boundsCenter(geometryBounds(moved)!);
		const restored = repositionGeometry(moved, movedBounds, [-20, 10]);
		for (let i = 0; i < home.coordinates[0].length; i++) {
			expect(restored.coordinates[0][i][0]).toBeCloseTo(home.coordinates[0][i][0], 4);
			expect(restored.coordinates[0][i][1]).toBeCloseTo(home.coordinates[0][i][1], 4);
		}
	});

	it('leaves a GeometryCollection untouched rather than guessing at a transform', () => {
		const collection: GeoJSON.GeometryCollection = { type: 'GeometryCollection', geometries: [] };
		expect(repositionGeometry(collection, [0, 0], [10, 10])).toBe(collection);
	});
});
