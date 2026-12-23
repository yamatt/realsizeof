# True Size Of — Plan

A privacy-respecting, ad-free reimplementation of [thetruesize.com](https://thetruesize.com), as a static site on GitHub Pages.

## 1. Goal

Let a user pick a region — a country, a continent, or a sea, ocean, or large lake — see it rendered on a world map in a random colour, and drag it anywhere on the map. As it moves, its on-screen shape/size is corrected so it still represents its _true_ relative size at that latitude (countering the distortion inherent in flat map projections) — the core "aha" of the original site (Greenland isn't actually bigger than Africa; Japan is about as long as UK-to-Spain), extended to things like "the Mediterranean is smaller than you think" or "Lake Superior vs. the North Sea."

No ads, no trackers, no analytics, no account, no backend. Everything ships as static files.

**Performance is a core requirement, not a nice-to-have.** Dragging is the whole interaction — if it stutters, the site fails at its one job. Framerate during drag should win over fidelity/features whenever they're in tension (e.g. simpler geometry over maximally-detailed geometry, a faster rendering path over a visually fancier one). See §4 for what this means concretely.

## 2. Non-goals (for now)

- Not trying to clone every feature of thetruesize.com (saved comparisons, embeds, etc.) — just the core compare-by-dragging experience.
- Not building a general-purpose GIS tool.
- Not supporting sub-national regions (US states, etc.) in v1 — countries, continents, and seas/oceans/lakes (see §3) only.
- Not picking a side on "how many continents are there" — see §3's continents note and §6d.
- Not optimizing for every historical/disputed-territory edge case on day one (see Open Questions).

## 3. Core features (MVP)

1. Full-viewport world map.
2. A search box covering multiple kinds of region — country, continent, sea, ocean, large lake — (by name, maybe ISO code for countries) that adds the selected shape to the map in a random colour.
3. The outline is draggable anywhere on the map.
4. While dragging, the shape is continuously re-scaled so its apparent size reflects true relative size at its current latitude, not just a naive re-projection.
5. Multiple regions (of any mix of kinds) can be placed/dragged at once, for side-by-side comparison.
6. A way to remove a placed region (click to deselect + delete, or a small "x").
7. Works on both desktop (mouse) and mobile/tablet (touch).
8. **Shareable URL**: the current state (which regions are placed, their colours, and where they've been dragged to) is reflected in the page URL, so copying/sending the link reproduces the same view for someone else. No account, no server-side storage — it's pure client-side state encoded into the URL (query string or hash).

**Decided (search):** one unified search box across all region kinds, with tabs (or an equivalent filter control) to narrow results to a specific kind — country, continent, sea, ocean, or lake — rather than either a single undifferentiated list or fully separate search boxes per kind.

**Decided (scaling):** a sea/ocean/lake/continent uses exactly the same drag/scale-correction mechanics as a country (§4) — no special-casing by kind. Only the search/browse UI (above) distinguishes region kinds; placement and dragging treat every region the same way.

**Note on continents:** "how many continents are there" is a genuinely contentious question (5/6/7-continent models disagree on Europe/Asia as one or two, and on whether the Americas are one or two). We're sidestepping the argument rather than taking a side: support all continents from the standard 7-continent model (Africa, Antarctica, Asia, Australia/Oceania, Europe, North America, South America) and leave the model debate alone rather than offering alternate groupings in v1.

**Decided (URL state):** encode all of it — region ids + position, assigned colours, and map viewport (center/zoom) — so a shared link reproduces the view exactly, not just equivalently (same positions but re-randomized colours, say). Stays compact-but-opaque (a long encoded string is fine); this is also the one deliberate exception to "no persisted state at all" in the privacy posture, and it's entirely client-side/in the link itself, never sent anywhere (§8).

### Likely v1.1+ (not blocking first release)

- Toggle for projection (Mercator vs. an equal-area option) to show _why_ the distortion happens.
- Keyboard-accessible alternative to drag (arrow keys to nudge a selected shape).
- Dark mode.
- Further region types (rivers by length? deserts? — only if the shape data makes it easy; see §6a).

## 4. The hard technical part: how dragging-with-correction actually works

This is the whole point of the site, so it's worth being explicit about the mechanism before writing code.

- The base map uses a standard web map projection (Web Mercator is the easy/default choice — it's what every slippy-map library speaks natively).
- Web Mercator inflates area as you move away from the equator, by a factor of roughly `1 / cos(latitude)` (the "scale factor" at a given latitude).
- The trick: when a country shape is drawn at its _true_ (original) location, render it at native map scale. When it's dragged to a _new_ latitude, scale the shape's geometry by the ratio of scale factors between the original latitude and the new latitude (`cos(originalLat) / cos(newLat)`, roughly — needs the exact Mercator derivation, not just a naive cosine, to be accurate), centered on the drag point. That correction is what makes a country "shrink" as you drag it toward the poles and "grow" as you drag it toward the equator, cancelling out Mercator's distortion so relative sizes stay visually true no matter where on the map two shapes sit.
- This means we're not really "moving" GeoJSON and reprojecting from scratch each time (expensive, and raw equal-area reprojection of a dragged shape doesn't actually look like a sensible "I moved this here" — it would deform in ways that look wrong). We're taking the _already-projected_ screen geometry and applying a scale correction as a function of latitude. That matches what thetruesize.com actually does.
- Implementation detail to pin down: do we scale around the shape's centroid, or around the cursor/touch point? (thetruesize.com scales around the shape's own center as it's dragged — worth confirming by testing against the original before committing.)

**Performance decisions, now that framerate is a stated priority:**

- Drag updates for the placed regions go through MapLibre's GeoJSON source `setData()` (or an equivalent efficient update path), driven off `requestAnimationFrame` rather than directly off every `pointermove` event — coalesce move events to one geometry update per frame so we're never doing more scale-correction math than the screen can actually show.
- Precompute/cache each region's base (undragged) projected geometry once, not on every frame — the per-frame work should be just the scale-correction multiply, not a full re-projection.
- This also feeds back into the country-data-resolution open question (§11 #1): lean toward the coarser/lighter Natural Earth resolution (or aggressive simplification of the finer one) unless a specific region looks obviously wrong at low detail, since fewer vertices to transform every frame is a direct framerate win — detail loses to speed when they trade off, per the §1 priority.
- Worth an early, rough perf spike (drag a couple of large/complex countries like Russia or Canada around, with several other regions also placed) before committing further UI work, to confirm the real-world framerate and find out early if we need to go further still (e.g. a custom WebGL layer for the draggable regions specifically).

**Decided:** MapLibre GL JS, not Leaflet — reversing the earlier Leaflet-by-preference call now that framerate is the explicit deciding factor (same basis as the tile/rendering stack in §5). MapLibre renders via WebGL (GPU-accelerated), where Leaflet's overlay rendering — even with its Canvas renderer — is CPU-bound 2D Canvas/DOM work; for a site whose entire point is smooth, continuous dragging of (sometimes large, detailed) shapes, MapLibre's rendering model is the better fit on the metric that now matters most. This does mean giving up Leaflet itself (familiarity, and that it's what thetruesize.com uses) in favour of the framerate win. See §5 for how it gets its tiles without compromising the privacy stance.

## 5. Map tiles & privacy

**Decided:** self-render our own vector tiles, bundled as a single [PMTiles](https://protomaps.com/) file and served as a static asset from GitHub Pages — no tile server, no third-party runtime requests, no API key. Rendered in **MapLibre GL JS** (per §4) via the [`pmtiles` protocol plugin](https://github.com/protomaps/PMTiles), which registers a `pmtiles://` URL scheme MapLibre can read tiles from directly over HTTP range requests.

**Revised source, twice:**

1. The plan originally called for building tiles from an OSM extract via Planetiler/Tilemaker. In practice, implementing milestone 1's basemap, that turned out to be the wrong tool for this job: we only ever need country/continent/ocean-scale detail (zoom 0–6), never street level, and Natural Earth's land/coastline data is purpose-built for exactly that, whereas OSM is a street-level dataset that has to be filtered and generalized down to get the same result. Swapped to Natural Earth via `world-atlas` (an npm-published TopoJSON mirror).
2. That first fix shipped, but surfaced a worse problem: `world-atlas`'s land/countries topology has an invalid, self-intersecting ring around the Arctic, producing a large, very visible gap/overfill band across Greenland, the Canadian Arctic Archipelago and Scandinavia on the live site — not the "faint tile-boundary seam" it was first (wrongly) assumed to be. Confirmed, by elimination, to be a defect in the source data itself, not our pipeline: it reproduced identically at every Natural Earth resolution `world-atlas` ships, in the dissolved "land" object and the per-country "countries" object, in raw untiled GeoJSON with no tippecanoe/pmtiles step at all, and survived both `mapshaper -clean` and ring-rewinding. Replaced `world-atlas` with [`@geo-maps/earth-lands-1km`](https://github.com/simonepri/geo-maps) (OSM-derived, pre-dissolved GeoJSON, ODbL-licensed) — confirmed clean at the same locations through the same elimination process.

Current pipeline: `@geo-maps/earth-lands-1km` (plain GeoJSON, no TopoJSON decoding step) → `tippecanoe` to cut vector tiles → the `pmtiles` CLI ([go-pmtiles](https://github.com/protomaps/go-pmtiles)) to pack them into one file. See `scripts/build-basemap.mjs` (run via `npm run build:basemap`).

- Current output: `static/basemap.pmtiles`, zoom 0–4 (capped below the originally-planned 6: this layer is only ever a generalized backdrop — a dragged region's precise outline comes from separate per-region data, §6 — so extra basemap detail past what's visible on screen at this scale buys nothing and roughly doubles the file per zoom level added), ~4.8 MB, land fill + ocean background. Checked into the repo like any other static asset. Comfortably inside GitHub Pages' budget (soft ~1 GB per site, ~100 GB/month bandwidth) with a lot of headroom to spare even as real country/continent/sea data is added.
- Styling is currently a minimal hand-written MapLibre style (flat land/ocean fill colours) rather than a full Mapbox-Streets-style reskin — there's no road/label data in this tileset to style, since none of that is relevant at the zoom levels this tool uses. A closer "Mapbox-like" look (if wanted) would mean refining this style's colours/typography choices, not swapping the data source again.
- Data licensing note: `@geo-maps` data is ODbL (OpenStreetMap's licence), which needs attribution and share-alike treatment for the data itself if we modify/redistribute it — folded into the existing open licensing question (§11).

What's unchanged from the original decision: self-rendered, bundled as one static file, no backend or tile server ever, PMTiles' HTTP range-request support is what makes "static file on GitHub Pages" sufficient.

- **Regeneration & publishing (§13)**: `.github/workflows/update-basemap.yml` runs `npm run build:basemap` monthly (plus `workflow_dispatch` for an on-demand run) and, if `static/basemap.pmtiles` changed, commits and pushes it straight to `main` — which in turn triggers the regular build/deploy workflow, so a changed basemap goes live automatically with no separate approval step.

This resolves the map-base-layer and rendering-tech open questions from the previous draft: MapLibre GL JS + a self-built, OSM-derived PMTiles basemap.

## 6. Region shape data

This needs more thought than it first looks like, because we now have (at least) four different kinds of shape, drawing on several different datasets with different conventions, resolutions, and licenses — this is flagged as unresolved rather than decided below.

### 6a. Countries

**Decided (revised from Natural Earth):** [`@geo-maps/countries-land-10km`](https://github.com/simonepri/geo-maps) (OSM-derived, ODbL), not Natural Earth as originally planned. Same reasoning as the basemap's data-source switch in §5 — one upstream data family instead of two, and `world-atlas`'s invalid-geometry defect (§5) is reason enough to not introduce Natural Earth data anywhere else in the project either. 10km absolute error, not the finer 1km/100m variants: a 20x+ size difference for detail that doesn't matter at the zoom levels this tool uses, same tradeoff as §5. Built by `scripts/build-regions.mjs` → `static/regions/countries.geojson`.

- Each source feature carries only an ISO 3166-1 alpha-3 code (e.g. `JPN`) and no name; names are resolved at build time via `i18n-iso-countries` and baked into the output (220 of 221 codes resolve automatically; Kosovo's `XKX` isn't a real ISO code, so it's a one-line manual override) — the client gets plain `{id, name, kind, geometry}` GeoJSON, never a country-name-lookup library of its own.
- **Open question, no solution yet:** how to handle disputed territories / multiple names for the same place / micro-states with tiny geometry that's hard to grab and drag. Confirmed as a real issue, but nobody has a concrete fix in mind right now — default/fallback for v1 is to just ship this dataset's own country list as-is and revisit specific disputes only if/when they come up as actual complaints, rather than trying to solve it up front.

### 6b. Seas, oceans, large lakes

- Oceans and lakes: Natural Earth also ships physical-vectors layers for oceans and lakes (`ne_*_ocean`, `ne_*_lakes`), so the same pipeline/source can likely cover large lakes and the major oceans without a second dataset.
- Seas are the harder case: a "sea" (Mediterranean, North Sea, Sea of Japan, ...) isn't a universally agreed-upon polygon the way a country border is — it's a named, commonly-understood-but-fuzzily-bounded part of an ocean. The standard reference for this is the IHO's "Limits of Oceans and Seas" (as digitized by [marineregions.org](https://www.marineregions.org/)/VLIZ, the "IHO Sea Areas" dataset) — free to use, but a different source, license, and geometry convention than Natural Earth, so it's a separate integration, not a free extension of §6a.
- **Open question (blocking, needs a decision before §6 work starts):** confirm marineregions.org's IHO Sea Areas as the seas source (license terms, attribution requirements), and confirm whether Natural Earth's ocean/lake layers are detailed enough for the "large lakes" use case or whether a dedicated lakes dataset (e.g. HydroLAKES) is needed for anything beyond the handful of largest lakes.
- Once sources are settled, all kinds likely still get unified into one internal shape format (GeoJSON/TopoJSON + a common `{id, name, kind, geometry}` record) so search/placement/drag code doesn't need to care which dataset a shape came from.

### 6c. Continents

- No separate shape dataset needed: a continent shape can be derived at build time by dissolving/unioning all countries that share a continent into one multipolygon, same source as §6a, just aggregated differently. **Needs revisiting now that §6a moved to `@geo-maps` instead of Natural Earth:** the original plan leaned on Natural Earth's own `CONTINENT` attribute per country, which `@geo-maps` doesn't carry (it ships only an ISO alpha-3 code) — so this now needs a separate country-code → continent lookup table added at build time (several small, well-known datasets/packages exist for this), not a free attribute read. Not yet implemented.
- Fixed list of 7 (see the continents note in §3) rather than a searchable long tail, so this is also simpler on the search/UI side than countries or seas.
- **Decided:** include Antarctica as a placeable continent, same as the other six — no special-casing.

### 6d. Common pipeline

- Pre-process whichever source shapefiles into a single simplified GeoJSON/TopoJSON bundle at build time (not shipped raw) — simplify geometry for file size and drag performance, keep enough detail to be recognisable.
- Build-time pipeline (not runtime) so the static site never fetches/parses raw shapefiles in the browser.

## 7. Tech stack (proposal)

- **SvelteKit, with the static adapter (`@sveltejs/adapter-static`)**, prerendered to plain files for GitHub Pages — used where it makes sense. "Where it makes sense" means: the app shell, search box/tabs, result list, placed-region list/legend, and other ordinary DOM UI are a natural fit for Svelte components and reactive state. The map surface and the drag/scale-correction loop are performance-sensitive, frame-by-frame canvas/SVG work with little benefit from a component-reactivity model — likely a thin Svelte wrapper around an otherwise framework-agnostic plain-TS map/render module, so that core logic stays unit-testable and swappable independent of the UI layer. Single-page app (no real routing needed for v1), so SvelteKit's value here is mainly its static-adapter build/output conventions rather than its router.
- Mapping: MapLibre GL JS + the PMTiles protocol plugin for the self-hosted OSM-derived basemap (§5), wrapped in a thin Svelte component per the point above.
- No build-time or runtime analytics, no CDNs beyond the fonts we choose to self-host.
- GitHub Actions workflows: build → deploy to `gh-pages` branch / GitHub Pages on push to main, plus the scheduled monthly data-refresh workflow (§13).

## 8. Privacy posture (the actual point of this project)

- No analytics (no GA, no Plausible-via-script, nothing). If we ever want usage insight, it'd have to be privacy-preserving and off by default, not a given.
- No ads, no affiliate links, no third-party embeds.
- No cookies, no localStorage beyond pure UX convenience (e.g. remembering last map view) — and even that should be clearly optional/stated. The one piece of persisted state, sharing via URL (§3.8), stays entirely client-side and in the link itself — never sent to, or stored on, a server.
- Minimize third-party network requests entirely; anything we can self-host (tiles, fonts, country data) we self-host.
- Add a one-line "why this exists / privacy stance" note somewhere visible (about panel or footer), so it's not just true but stated.
- Reasonable CSP headers via `<meta>` tag (GitHub Pages can't set custom HTTP headers, so CSP has to be meta-tag-based, which has some limitations — worth knowing going in).

## 9. Accessibility & mobile

- Touch drag must work as well as mouse drag (pointer events, not mouse-only listeners).
- Search box must be keyboard-navigable (type-ahead, arrow keys through results, enter to select).
- Dragged shapes need _some_ non-pointer way to be manipulated for keyboard/screen-reader users (v1.1 candidate above) — flagging now so it's not forgotten entirely.
- Color choice for "random colour per country" should avoid pure-random picks that could produce poor contrast against ocean/land or against each other — pick from a curated palette randomly rather than fully random RGB.

## 10. Testing

- Unit tests for the core scale-correction math (this is the one piece of logic that must be _right_, independent of UI).
- Visual/manual check against thetruesize.com for a couple of known comparisons (Greenland vs Africa, Japan vs UK-Spain) as a sanity check that our correction matches reality.
- Basic end-to-end smoke test (search → place → drag) via Playwright, if we want CI confidence beyond unit tests.
- **Framerate check** (per the §1 priority): manually profile dragging with several large/detailed regions placed at once (e.g. Russia, Canada, a couple of oceans) using the browser's performance panel, and treat a janky drag as a bug to fix, not a known limitation to note and move past.

## 11. Open questions to discuss

1. **Country data source & resolution**: ✅ decided (§6a) -- `@geo-maps/countries-land-10km`, merged with the handful of small states/territories only the finer `-1km` variant carries. Disputed territories/micro-states remain an accepted, unsolved gap; Monaco and Vatican City are missing from this entire data family at every resolution and would need a different source entirely.
2. **Seas/oceans/lakes data source**: confirm marineregions.org IHO Sea Areas for seas, and whether Natural Earth's ocean/lake layers suffice or a dedicated lakes dataset (e.g. HydroLAKES) is needed. (§6b)
3. **Multiple regions**: ✅ no limit imposed; a collapsible list (hidden entirely at one region, shown with a count/expand toggle at two or more) shows every placed region with a colour swatch and a remove button, so removal doesn't need a mouse-precise hit on the map. On the map itself, double-click removes a placed region (not single-click, which milestone 5 needs free for starting a drag).
4. License for the project itself (repo currently has a LICENSE file — worth confirming it says what we want, e.g. MIT, and that it's compatible with the Natural Earth / marineregions.org data licenses for redistribution).
5. **Naming**: ✅ decided -- "realsizeof". The repo was renamed to match (`yamatt/realsizeof`); `package.json`'s name, the deploy workflow's `BASE_PATH`, and the README were all updated to the new slug.

**Decided since this list was last reviewed:** map base layer & rendering tech (§4/§5 — MapLibre GL JS + self-built OSM PMTiles, chosen over Leaflet for framerate); search UI (§3 — one unified search box, with tabs/filters to narrow by region kind); scaling (§3 — identical drag/scale mechanics across all region kinds); URL state (§3 — encodes region ids/position, colours, and viewport); app framework (§7 — SvelteKit with the static adapter); Antarctica (§6c — included as a placeable continent); CI/publishing (§13 — monthly scheduled data-refresh workflow alongside the regular build/deploy workflow).

## 12. Rough milestones

1. **Scaffold**: SvelteKit project (static adapter), GitHub Pages deploy workflow, empty full-viewport map rendering with chosen base layer. ✅
2. **Basemap**: real self-built land/ocean PMTiles backdrop (§5), rendered in MapLibre. ✅
3. **Static region layer**: ✅ country GeoJSON bundle built/pipelined (§6a), one hardcoded country (Japan) rendered on the map as a proof of the data/rendering path. Continents (derived from the same data, §6c) and seas/oceans/lakes (§6b) still to come.
4. **Search**: ✅ search box wired to the region list (substring match, diacritic-insensitive, plus a small alias list for names that differ more than accents -- "Turkey" finding "Türkiye", "Ivory Coast" finding "Cote d'Ivoire", and the like; keyboard arrow/enter navigation + click; curated-palette random colour per placement). Only countries exist to search yet; continents/seas/oceans/lakes join once §6b/§6c are done.
5. **Drag + correction**: implement and verify the latitude scale-correction math; drag one region around and confirm it matches thetruesize.com's behaviour on known comparisons.
6. **Multiple regions**: ✅ placing several at once (any mix of kinds), each removable, done ahead of schedule alongside milestone 4 (see §11 item 3). Dragging them is still milestone 5's job.
7. **URL state**: encode/decode placed regions + positions to/from the URL so a link reproduces the view.
8. **Continents**: derive the 7 continent shapes from the country dataset and wire into search/placement.
9. **Seas/oceans/lakes**: integrate the second data source once §6b is resolved, extend search/placement to cover it.
10. **Polish**: mobile/touch, accessibility pass, privacy note, favicon/branding, README.
11. **CI/publishing**: ✅ monthly scheduled data-refresh workflow (§13) alongside the regular build/deploy workflow — currently covers the basemap; extend to the region-shape bundle once §6b is built.
12. **Ship**: GitHub Pages live, README updated with link + screenshot.

## 13. CI & publishing

Two separate GitHub Actions workflows, not one:

1. **Build & deploy** (`deploy.yml`) — on every push to `main`: build the SvelteKit site (static adapter) and publish it to GitHub Pages. Ordinary CI/CD, runs whenever code changes.
2. **Monthly data refresh** (`update-basemap.yml`) — on a monthly `schedule` trigger (plus a manual `workflow_dispatch` so it can be re-run on demand): re-run `npm run build:basemap` against the latest `@geo-maps/earth-lands-1km` release, and commit + push `static/basemap.pmtiles` straight to `main` if it changed, which triggers workflow 1 and goes live with no separate approval step. Once §6b lands, extend this workflow (or add a sibling) to also refresh the country/continent/sea/ocean/lake shape bundle. This is what keeps the map data from silently going stale, without needing any live service: the site is still 100% static between refreshes. (Worth remembering: this is how the Arctic gap bug in §5 reached the live site in the first place — a routine data refresh with a defect only a visual check could catch, not CI. Nothing currently re-checks a refreshed basemap before it deploys.)

Both workflows are build-time-only — nothing about them runs in the visitor's browser or touches user data, so they don't affect the privacy posture (§8).
