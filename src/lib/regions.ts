import { asset } from '$app/paths';

export type RegionKind = 'country';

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
export interface Placement {
	id: string;
	region: RegionFeature;
	color: string;
}

export async function loadCountries(): Promise<RegionFeature[]> {
	const response = await fetch(asset('regions/countries.geojson'));
	const collection: GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProperties> =
		await response.json();
	return collection.features;
}
