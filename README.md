# realsizeof

A static, ad-free, privacy-respecting version of [thetruesize.com](https://thetruesize.com) — pick a country, continent, sea, ocean, or lake, and drag it around the map to see its true relative size, free of map-projection distortion.

See [PLAN.md](./PLAN.md) for the project plan and design decisions.

Built with SvelteKit (static adapter) and MapLibre GL JS, deployed to GitHub Pages.

The favicon is a circular crop of NASA's ["Blue Marble"](https://en.wikipedia.org/wiki/The_Blue_Marble) photograph (AS17-148-22727), taken by the Apollo 17 crew in 1972 — a work of the US federal government and in the public domain.

## Licensing

The application source code in this repository is [MIT licensed](./LICENSE).

The map and region data under `static/basemap.pmtiles` and `static/regions/` is a separate matter, built from two upstream sources with different terms:

- **OpenStreetMap**, via the [`@geo-maps`](https://github.com/simonepri/geo-maps) package (the basemap, and most country/continent shapes). OSM data is [ODbL](https://opendatacommons.org/licenses/odbl/)-licensed, which requires attribution and that redistributed derived data stay under compatible terms. Accordingly: **© OpenStreetMap contributors, available under the Open Database License**, and the built `static/basemap.pmtiles` and `static/regions/*.geojson` files are likewise offered under the ODbL.
- **[Natural Earth](https://www.naturalearthdata.com/)** (Antarctica's shape, Scotland and Wales, seas, oceans and lakes). Natural Earth data is public domain with no legal restriction; their requested (not required) courtesy credit is: _"Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com."_

See [PLAN.md §6](./PLAN.md) for exactly which file came from which source.

## Adding features

Add features to your project with `sv add`:

```sh
npx sv add
```

For example, to add Tailwind CSS:

```sh
npx sv add tailwindcss
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.
