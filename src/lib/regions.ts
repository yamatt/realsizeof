import { asset } from '$app/paths';

export type RegionKind = 'country';

export interface RegionProperties {
	id: string;
	name: string;
	kind: RegionKind;
}

export type RegionFeature = GeoJSON.Feature<GeoJSON.Geometry, RegionProperties>;

export async function loadCountries(): Promise<RegionFeature[]> {
	const response = await fetch(asset('regions/countries.geojson'));
	const collection: GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProperties> =
		await response.json();
	return collection.features;
}
