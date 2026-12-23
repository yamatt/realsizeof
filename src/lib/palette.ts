// A curated palette for "random colour per placed region" (PLAN.md §9):
// picking randomly from a fixed, hand-checked set of colours rather than
// rolling a fully random RGB value, which could land on something washed
// out, too close to the basemap's land/ocean tones, or clashing badly with
// another placed region.
const palette = [
	'#e07a5f', // terracotta
	'#3d5a80', // steel blue
	'#9c6644', // umber
	'#2a9d8f', // teal
	'#e9c46a', // gold
	'#8338ec', // violet
	'#d62828', // brick red
	'#606c38' // olive
];

export function randomColor(): string {
	return palette[Math.floor(Math.random() * palette.length)];
}
