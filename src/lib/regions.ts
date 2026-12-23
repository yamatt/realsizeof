import { asset } from '$app/paths';
import { boundsCenter, geometryBounds } from './geometry';

export type RegionKind = 'country' | 'continent' | 'sea' | 'ocean' | 'lake';

export interface RegionProperties {
	id: string;
	name: string;
	kind: RegionKind;
}

export type RegionFeature = GeoJSON.Feature<GeoJSON.Geometry, RegionProperties>;

// One region currently placed on the map (PLAN.md §3.5/§3.6: several at
// once, each removable). `id` identifies this placement, not the region --
// deliberately distinct, since the same region can be placed more than
// once (e.g. to compare a copy dragged elsewhere against the original).
//
// `homeCenter` and `currentCenter` are both the region's bounding-box
// midpoint (PLAN.md §4/§6a), not a true area-weighted centroid -- `home`
// is fixed at placement time (the region's real position, and the
// reference latitude its true size is anchored to); `current` moves as
// the region is dragged, and is what WorldMap.svelte's scale-correction
// transform actually renders. The two start identical (freshly placed,
// not yet dragged); dragging only ever changes `current`.
//
// `rotation` is in degrees, applied around `currentCenter` after the
// scale-correction transform (PLAN.md §4) -- purely cosmetic orientation,
// for lining a shape's long axis up against another's, with no effect on
// its (already true-to-size) area.
export interface Placement {
	id: string;
	region: RegionFeature;
	color: string;
	homeCenter: GeoJSON.Position;
	currentCenter: GeoJSON.Position;
	rotation: number;
}

function homeCenterOf(region: RegionFeature): GeoJSON.Position {
	const bounds = geometryBounds(region.geometry);
	// A GeometryCollection (not produced by this app's own data) has no
	// bounds to anchor on; falls back to the world's centre rather than
	// crashing, since this is a defensive fallback, not an expected path.
	return bounds ? boundsCenter(bounds) : [0, 0];
}

export function createPlacement(id: string, region: RegionFeature, color: string): Placement {
	const center = homeCenterOf(region);
	return { id, region, color, homeCenter: center, currentCenter: center, rotation: 0 };
}

// Rebuilds a placement from URL state (urlState.ts): same homeCenter
// derivation as createPlacement (deterministic from the region's own
// geometry, so it doesn't need to travel in the URL), but current position
// and rotation come from what was shared rather than defaults.
export function restorePlacement(
	id: string,
	region: RegionFeature,
	color: string,
	currentCenter: GeoJSON.Position,
	rotation: number
): Placement {
	return { id, region, color, homeCenter: homeCenterOf(region), currentCenter, rotation };
}

// `asset()`'s parameter is a literal union SvelteKit generates from the
// actual static files present, so this takes the already-resolved URL
// rather than a path -- a generic `path: string` parameter would widen
// past that union at the call site below.
async function loadFeatureCollection(url: string): Promise<RegionFeature[]> {
	const response = await fetch(url);
	const collection: GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProperties> =
		await response.json();
	return collection.features;
}

// All four files share one `{id, name, kind, geometry}` shape (PLAN.md §6d),
// so the rest of the app -- search, placement, drag -- treats every region
// the same regardless of which file it came from.
export async function loadRegions(): Promise<RegionFeature[]> {
	const [countryFeatures, continentFeatures, seaOceanFeatures, lakeFeatures] = await Promise.all([
		loadFeatureCollection(asset('regions/countries.geojson')),
		loadFeatureCollection(asset('regions/continents.geojson')),
		loadFeatureCollection(asset('regions/seas-oceans.geojson')),
		loadFeatureCollection(asset('regions/lakes.geojson'))
	]);
	return [...countryFeatures, ...continentFeatures, ...seaOceanFeatures, ...lakeFeatures];
}
