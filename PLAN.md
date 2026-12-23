# True Size Of — Plan

A privacy-respecting, ad-free reimplementation of [thetruesize.com](https://thetruesize.com), as a static site on GitHub Pages.

## 1. Goal

Let a user pick a region — a country, a continent, or a sea, ocean, or large lake — see it rendered on a world map in a random colour, and drag it anywhere on the map. As it moves, its on-screen shape/size is corrected so it still represents its *true* relative size at that latitude (countering the distortion inherent in flat map projections) — the core "aha" of the original site (Greenland isn't actually bigger than Africa; Japan is about as long as UK-to-Spain), extended to things like "the Mediterranean is smaller than you think" or "Lake Superior vs. the North Sea."

No ads, no trackers, no analytics, no account, no backend. Everything ships as static files.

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

**Decided (search):** one unified search box across all region kinds, with tabs (or an equivalent filter control) to narrow results to a specific kind — country, continent, sea, ocean, or lake — rather than either a single undifferentiated list or fully separate search boxes per kind. Drag/scale mechanics themselves stay identical across kinds; only the search/browse UI distinguishes them.

**Note on continents:** "how many continents are there" is a genuinely contentious question (5/6/7-continent models disagree on Europe/Asia as one or two, and on whether the Americas are one or two). We're sidestepping the argument rather than taking a side: support all continents from the standard 7-continent model (Africa, Antarctica, Asia, Australia/Oceania, Europe, North America, South America) and leave the model debate alone rather than offering alternate groupings in v1.

**Open question (URL state):** what exactly goes in the URL — region ids + current lat/lng (and maybe rotation, if we ever add that) is the minimum; do we also encode assigned colours (so a reloaded/shared link looks identical, not just same positions with new random colours) and map viewport (center/zoom)? Needs to stay compact and human-unreadable-but-not-alarming (a long opaque-ish string is fine; this is also the first feature that's an *exception* to "no state at all" in the privacy posture, so it's worth being explicit that it's all client-side/in the URL itself, never sent anywhere).

### Likely v1.1+ (not blocking first release)
- Toggle for projection (Mercator vs. an equal-area option) to show *why* the distortion happens.
- Keyboard-accessible alternative to drag (arrow keys to nudge a selected shape).
- Dark mode.
- Further region types (rivers by length? deserts? — only if the shape data makes it easy; see §6a).

## 4. The hard technical part: how dragging-with-correction actually works

This is the whole point of the site, so it's worth being explicit about the mechanism before writing code.

- The base map uses a standard web map projection (Web Mercator is the easy/default choice — it's what every slippy-map library speaks natively).
- Web Mercator inflates area as you move away from the equator, by a factor of roughly `1 / cos(latitude)` (the "scale factor" at a given latitude).
- The trick: when a country shape is drawn at its *true* (original) location, render it at native map scale. When it's dragged to a *new* latitude, scale the shape's geometry by the ratio of scale factors between the original latitude and the new latitude (`cos(originalLat) / cos(newLat)`, roughly — needs the exact Mercator derivation, not just a naive cosine, to be accurate), centered on the drag point. That correction is what makes a country "shrink" as you drag it toward the poles and "grow" as you drag it toward the equator, cancelling out Mercator's distortion so relative sizes stay visually true no matter where on the map two shapes sit.
- This means we're not really "moving" GeoJSON and reprojecting from scratch each time (expensive, and raw equal-area reprojection of a dragged shape doesn't actually look like a sensible "I moved this here" — it would deform in ways that look wrong). We're taking the *already-projected* screen geometry and applying a scale correction as a function of latitude. That matches what thetruesize.com actually does.
- Implementation detail to pin down: do we scale around the shape's centroid, or around the cursor/touch point? (thetruesize.com scales around the shape's own center as it's dragged — worth confirming by testing against the original before committing.)

**Decided:** Leaflet (§5) — it's what thetruesize.com itself uses, it's battle-tested for exactly this (tiles/zoom/pan/overlays), and it's a library you already know and like. See §5 for how it gets its tiles without compromising the privacy stance.

## 5. Map tiles & privacy

**Decided:** self-render our own vector tiles from OpenStreetMap data, bundled as a single [PMTiles](https://protomaps.com/) file and served as a static asset from GitHub Pages — no tile server, no third-party runtime requests, no API key. Rendered in **Leaflet** (per §4) using [`protomaps-leaflet`](https://github.com/protomaps/protomaps-leaflet) — Protomaps' own Leaflet plugin that reads a `.pmtiles` file directly as a Leaflet layer and paints it from a small per-layer style rules object, no separate vector-tile-capable map engine required. Styled so it reads as a clean, Mapbox-Streets-like basemap (soft land/water colours, light place/coastline labels) rather than the default OSM "everything visible" look.

How this works in practice:
- A build-time (not runtime) pipeline pulls an OSM extract and generates vector tiles into one `.pmtiles` file, using a tool like [Planetiler](https://github.com/onthegomap/planetiler) or [Tilemaker](https://github.com/systemed/tilemaker) — both are designed for exactly this ("build your own basemap tiles from OSM, offline, no server").
- Since we only need country/continent/sea-scale detail (not street-level), the tile set stays low-zoom (roughly z0–z6/7), which keeps the `.pmtiles` file a reasonable size to regenerate and commit/publish regularly.
- **Regeneration cadence**: a scheduled GitHub Actions workflow (e.g. monthly) re-pulls the OSM extract, rebuilds the `.pmtiles` file, and publishes the refreshed tiles (as a repo asset or a release asset, whichever keeps the main repo lean) — so the basemap drifts along with OSM edits without needing a live service.
- The PMTiles format lets the Leaflet plugin fetch only the byte ranges it needs over plain HTTP range requests, so "static file on GitHub Pages" really is enough — no backend, no tile server, ever.
- Style: `protomaps-leaflet`'s paint rules are simpler than a full MapLibre style spec (no style-expression language, just per-layer colour/width/label rules in JS), so "Mapbox-like" here means hand-tuning those rules toward Mapbox Streets' palette and label density, not reusing a MapLibre style JSON verbatim. Worth a quick prototype early to confirm this gets close enough to the look you want before investing more in it — if the styling ceiling turns out too low, MapLibre GL JS (which *can* consume full Mapbox-style JSON) is the fallback, at the cost of moving off Leaflet.

This resolves the map-base-layer and rendering-tech open questions from the previous draft: Leaflet + self-built OSM-derived PMTiles via `protomaps-leaflet`.

## 6. Region shape data

This needs more thought than it first looks like, because we now have (at least) four different kinds of shape, drawing on several different datasets with different conventions, resolutions, and licenses — this is flagged as unresolved rather than decided below.

### 6a. Countries
- Source: [Natural Earth](https://www.naturalearthdata.com/) (public domain) is the standard choice — comes in multiple resolutions (1:10m / 1:50m / 1:110m), has a sensible country list, permissive license, and is what most "compare country sizes" projects use. Alternative: [geoBoundaries](https://www.geoboundaries.org/) (also open, slightly different disputed-territory handling).
- Need a name → ISO code → geometry lookup for the search box (e.g. ISO 3166-1 alpha-2/alpha-3 + common names, so "UK"/"United Kingdom"/"Great Britain" all resolve).
- **Open question:** how to handle disputed territories / multiple names for the same place / micro-states with tiny geometry that's hard to grab and drag. Probably: ship Natural Earth's own country list as-is for v1, revisit specific disputes only if they come up.

### 6b. Seas, oceans, large lakes
- Oceans and lakes: Natural Earth also ships physical-vectors layers for oceans and lakes (`ne_*_ocean`, `ne_*_lakes`), so the same pipeline/source can likely cover large lakes and the major oceans without a second dataset.
- Seas are the harder case: a "sea" (Mediterranean, North Sea, Sea of Japan, ...) isn't a universally agreed-upon polygon the way a country border is — it's a named, commonly-understood-but-fuzzily-bounded part of an ocean. The standard reference for this is the IHO's "Limits of Oceans and Seas" (as digitized by [marineregions.org](https://www.marineregions.org/)/VLIZ, the "IHO Sea Areas" dataset) — free to use, but a different source, license, and geometry convention than Natural Earth, so it's a separate integration, not a free extension of §6a.
- **Open question (blocking, needs a decision before §6 work starts):** confirm marineregions.org's IHO Sea Areas as the seas source (license terms, attribution requirements), and confirm whether Natural Earth's ocean/lake layers are detailed enough for the "large lakes" use case or whether a dedicated lakes dataset (e.g. HydroLAKES) is needed for anything beyond the handful of largest lakes.
- Once sources are settled, all kinds likely still get unified into one internal shape format (GeoJSON/TopoJSON + a common `{id, name, kind, geometry}` record) so search/placement/drag code doesn't need to care which dataset a shape came from.

### 6c. Continents
- No separate shape dataset needed: Natural Earth's country polygons already carry a `CONTINENT` attribute, so a continent shape can be derived at build time by dissolving/unioning all countries that share a continent value into one multipolygon. Same source as §6a, just aggregated differently — no new license or convention to deal with.
- Fixed list of 7 (see the continents note in §3) rather than a searchable long tail, so this is also simpler on the search/UI side than countries or seas.
- **Open question:** does Antarctica make sense in this comparison tool at all (it's enormous and sparsely differentiated on most world projections) — probably still worth including for completeness/consistency, but worth a sanity check once it's actually on screen.

### 6d. Common pipeline
- Pre-process whichever source shapefiles into a single simplified GeoJSON/TopoJSON bundle at build time (not shipped raw) — simplify geometry for file size and drag performance, keep enough detail to be recognisable.
- Build-time pipeline (not runtime) so the static site never fetches/parses raw shapefiles in the browser.

## 7. Tech stack (proposal)

- **Svelte, where it makes sense** — via Vite (plain Svelte + Vite, static build; SvelteKit only if we end up wanting its routing/adapter conveniences, with the static adapter for GitHub Pages). "Where it makes sense" means: the app shell, search box, result list, placed-region list/legend, and other ordinary DOM UI are a natural fit for Svelte components and reactive state. The map surface and the drag/scale-correction loop are performance-sensitive, frame-by-frame canvas/SVG work with little benefit from a component-reactivity model — likely a thin Svelte wrapper around an otherwise framework-agnostic plain-TS map/render module, so that core logic stays unit-testable and swappable independent of the UI layer.
- Mapping: Leaflet + `protomaps-leaflet` for the self-hosted OSM-derived PMTiles basemap (§5), wrapped in a thin Svelte component per the point above.
- No build-time or runtime analytics, no CDNs beyond the fonts we choose to self-host.
- GitHub Actions workflow: build → deploy to `gh-pages` branch / GitHub Pages, on push to main.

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
- Dragged shapes need *some* non-pointer way to be manipulated for keyboard/screen-reader users (v1.1 candidate above) — flagging now so it's not forgotten entirely.
- Color choice for "random colour per country" should avoid pure-random picks that could produce poor contrast against ocean/land or against each other — pick from a curated palette randomly rather than fully random RGB.

## 10. Testing

- Unit tests for the core scale-correction math (this is the one piece of logic that must be *right*, independent of UI).
- Visual/manual check against thetruesize.com for a couple of known comparisons (Greenland vs Africa, Japan vs UK-Spain) as a sanity check that our correction matches reality.
- Basic end-to-end smoke test (search → place → drag) via Playwright, if we want CI confidence beyond unit tests.

## 11. Open questions to discuss

1. **Country data source & resolution**: Natural Earth 1:50m vs 1:110m (file size/performance vs. detail), and how to handle disputed territories/micro-states.
2. **Seas/oceans/lakes data source**: confirm marineregions.org IHO Sea Areas for seas, and whether Natural Earth's ocean/lake layers suffice or a dedicated lakes dataset (e.g. HydroLAKES) is needed. (§6b)
3. Multiple simultaneous regions on screen — any limit? Any UI for listing/managing what's currently placed (besides clicking each one)?
4. **URL state encoding**: exactly what's encoded (region ids + position, vs. also colour and map viewport), and how compact/readable it should be. (§3.8)
5. **Svelte scope**: plain Svelte + Vite, or SvelteKit with the static adapter? Leaning toward plain Svelte + Vite for a site this size unless we find a concrete reason to want SvelteKit's routing. (§7)
6. Include Antarctica as a placeable continent, or leave it out as a special case? (§6c)
7. Any branding/naming — is "truesizeof" (per the repo name) the public-facing name, distinct enough from the original to avoid confusion, or do we want a clearly different name/visual identity?
8. License for the project itself (repo currently has a LICENSE file — worth confirming it says what we want, e.g. MIT, and that it's compatible with the Natural Earth / marineregions.org data licenses for redistribution).

**Decided since this list was last reviewed:** map base layer & rendering tech (§4/§5 — Leaflet + self-built OSM PMTiles via `protomaps-leaflet`); search UI (§3 — one unified search box, with tabs/filters to narrow by region kind).

## 12. Rough milestones

1. **Scaffold**: Svelte + Vite project, GitHub Pages deploy workflow, empty full-viewport map rendering with chosen base layer.
2. **Static region layer**: country GeoJSON bundle built/pipelined in first (continents, derived from the same data, can follow quickly; seas/oceans/lakes come later once §6b is settled), one hardcoded country rendered on the map.
3. **Search**: search box wired to the region list, selecting one places it in a random colour at its true location.
4. **Drag + correction**: implement and verify the latitude scale-correction math; drag one region around and confirm it matches thetruesize.com's behaviour on known comparisons.
5. **Multiple regions**: support placing/dragging several at once (any mix of kinds), remove/reset.
6. **URL state**: encode/decode placed regions + positions to/from the URL so a link reproduces the view.
7. **Continents**: derive the 7 continent shapes from the country dataset and wire into search/placement.
8. **Seas/oceans/lakes**: integrate the second data source once §6b is resolved, extend search/placement to cover it.
9. **Polish**: mobile/touch, accessibility pass, privacy note, favicon/branding, README.
10. **Ship**: GitHub Pages live, README updated with link + screenshot.
