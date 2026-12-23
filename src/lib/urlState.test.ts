import { describe, expect, it } from 'vitest';
import { decodeState, encodeState } from './urlState';

function placement(id: string, color: string, center: GeoJSON.Position, rotation = 0) {
	return {
		region: { properties: { id } },
		color,
		currentCenter: center,
		rotation
	};
}

describe('encodeState / decodeState', () => {
	it('round-trips a single placement with no viewport', () => {
		const hash = encodeState([placement('JPN', '#e07a5f', [139.7, 35.7], 0)]);
		const decoded = decodeState(hash);
		expect(decoded).toEqual({
			v: 1,
			p: [{ i: 'JPN', c: '#e07a5f', x: 139.7, y: 35.7, r: 0 }],
			m: undefined
		});
	});

	it('round-trips multiple placements, a rotation, and a viewport', () => {
		const hash = encodeState(
			[
				placement('JPN', '#e07a5f', [139.7, 35.7], 0),
				placement('GBR', '#3d5a80', [-3.5, 54.0], 45.5)
			],
			{ x: 10, y: 20, z: 3.5 }
		);
		const decoded = decodeState(hash);
		expect(decoded?.p).toHaveLength(2);
		expect(decoded?.p[1]).toEqual({ i: 'GBR', c: '#3d5a80', x: -3.5, y: 54, r: 45.5 });
		expect(decoded?.m).toEqual({ x: 10, y: 20, z: 3.5 });
	});

	it('round-trips no placements at all', () => {
		const hash = encodeState([]);
		expect(decodeState(hash)).toEqual({ v: 1, p: [], m: undefined });
	});

	it('rounds coordinates/rotation/zoom to keep the URL short', () => {
		const hash = encodeState([placement('JPN', '#e07a5f', [139.123456, 35.987654], 12.345)], {
			x: 1.23456,
			y: 2.34567,
			z: 3.456
		});
		const decoded = decodeState(hash);
		expect(decoded?.p[0]).toEqual({ i: 'JPN', c: '#e07a5f', x: 139.1235, y: 35.9877, r: 12.3 });
		expect(decoded?.m).toEqual({ x: 1.2346, y: 2.3457, z: 3.46 });
	});

	it('returns null for an empty hash', () => {
		expect(decodeState('')).toBeNull();
		expect(decodeState('#')).toBeNull();
	});

	it('returns null for garbage that is not valid JSON', () => {
		expect(decodeState('#not-json-at-all')).toBeNull();
	});

	it('returns null for valid JSON missing the expected shape', () => {
		expect(decodeState(encodeURIComponent(JSON.stringify({ foo: 'bar' })))).toBeNull();
		expect(decodeState(encodeURIComponent(JSON.stringify({ v: 1 })))).toBeNull();
	});

	it('returns null for an unrecognised version, rather than guessing', () => {
		const futureFormat = encodeURIComponent(JSON.stringify({ v: 99, p: [] }));
		expect(decodeState(futureFormat)).toBeNull();
	});

	it('drops individual malformed placement entries but keeps the rest', () => {
		const mixed = encodeURIComponent(
			JSON.stringify({
				v: 1,
				p: [
					{ i: 'JPN', c: '#e07a5f', x: 1, y: 2, r: 0 },
					{ i: 'GBR' }, // missing fields
					'not even an object',
					{ i: 'FRA', c: '#3d5a80', x: 3, y: 4, r: 5 }
				]
			})
		);
		const decoded = decodeState(mixed);
		expect(decoded?.p).toEqual([
			{ i: 'JPN', c: '#e07a5f', x: 1, y: 2, r: 0 },
			{ i: 'FRA', c: '#3d5a80', x: 3, y: 4, r: 5 }
		]);
	});

	it('ignores a malformed viewport but keeps the placements', () => {
		const hash = encodeURIComponent(
			JSON.stringify({ v: 1, p: [{ i: 'JPN', c: '#e07a5f', x: 1, y: 2, r: 0 }], m: { x: 1 } })
		);
		const decoded = decodeState(hash);
		expect(decoded?.m).toBeUndefined();
		expect(decoded?.p).toHaveLength(1);
	});

	it('tolerates a leading # as produced by location.hash', () => {
		const hash = encodeState([placement('JPN', '#e07a5f', [1, 2], 0)]);
		expect(decodeState(`#${hash}`)).toEqual(decodeState(hash));
	});
});
