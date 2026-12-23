// Common names that differ enough from a country's official ISO name that
// substring search alone won't find it -- e.g. Türkiye's official name
// means searching "Turkey" (the name most people actually know, and the
// only spelling most keyboards can type) finds nothing without this list.
// Diacritics alone (SearchBox's normalize()) don't cover these: the names
// differ by more than accents.
//
// Deliberately a short, practical list of well-known real-world mismatches,
// not an exhaustive one -- add to it as more come up, the same way
// scripts/build-regions.mjs's nameOverrides grows.
export const countryAliases: Record<string, string[]> = {
	TUR: ['Turkey'],
	CIV: ['Ivory Coast'],
	CZE: ['Czechia'],
	MMR: ['Burma'],
	SWZ: ['Swaziland'],
	NLD: ['Holland'],
	LAO: ['Laos']
};
