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
8. **Rotation**: a placed region can also be spun in place (purely cosmetic — orientation only, no effect on its already-true-to-size area), for lining a shape's long axis up against another's. Mouse: hover directly over the region and scroll the wheel — scrolling anywhere else still zooms the map as normal. Touch: two fingers on the region, twisted like a dial. **Decided (explicit trade-off):** wheel rotation moves in fixed, coarse steps (10° per tick) rather than tracking scroll-delta magnitude for fine-grained control — accepted as a reasonable compromise for a control (the wheel) that isn't really built for continuous rotation anyway.
9. **Shareable URL**: the current state (which regions are placed, their colours, and where they've been dragged to) is reflected in the page URL, so copying/sending the link reproduces the same view for someone else. No account, no server-side storage — it's pure client-side state encoded into the URL (query string or hash).

**Decided (search):** one unified search box across all region kinds, with tabs (or an equivalent filter control) to narrow results to a specific kind — country, continent, sea, ocean, or lake — rather than either a single undifferentiated list or fully separate search boxes per kind.

**Decided (scaling):** a sea/ocean/lake/continent uses exactly the same drag/scale-correction mechanics as a country (§4) — no special-casing by kind. Only the search/browse UI (above) distinguishes region kinds; placement and dragging treat every region the same way.

**Note on continents:** "how many continents are there" is a genuinely contentious question (5/6/7-continent models disagree on Europe/Asia as one or two, and on whether the Americas are one or two). We're sidestepping the argument rather than taking a side: support all continents from the standard 7-continent model (Africa, Antarctica, Asia, Australia/Oceania, Europe, North America, South America) and leave the model debate alone rather than offering alternate groupings in v1.

**Decided (URL state):** encode all of it — region ids + position, assigned colours, and map viewport (center/zoom) — so a shared link reproduces the view exactly, not just equivalently (same positions but re-randomized colours, say). Stays compact-but-opaque (a long encoded string is fine); this is also the one deliberate exception to "no persisted state at all" in the privacy posture, and it's entirely client-side/in the link itself, never sent anywhere (§8).

**✅ Done (milestone 7).** Implemented in `src/lib/urlState.ts` (pure, dependency-free `encodeState`/`decodeState`, unit-tested — `urlState.test.ts` — independent of the DOM, same pattern as `projection.ts`/`geometry.ts`), wired through `src/routes/+page.svelte`. State lives in the URL **hash**, not a query string — deliberately: a hash fragment is never sent in the HTTP request itself, so it never reaches GitHub Pages' server/CDN logs, a small extra privacy win on top of being purely client-side. The hash is kept continuously in sync via `history.replaceState` (not `pushState`, so dragging/rotating/panning doesn't spam the back-button history) as the user interacts — there's no separate "Share" button, since the address bar is always already the shareable link.

`decodeState` never throws: a missing, empty, hand-edited, or corrupted hash is simply treated as "nothing to restore" (confirmed directly — loading a garbage hash doesn't error or break the page), and a version tag on the format guards against a future format change misreading an old link. On load, restoring a region looks it up by its stable id (a country's ISO3 code) in the already-loaded region data, rather than re-serializing its geometry — a stale/unrecognised id (e.g. from a very old or manually-edited link) is just skipped rather than crashing. `homeCenter` is deliberately never serialized: it's always deterministically recomputed from the region's own geometry (`regions.ts`'s new `restorePlacement`, sharing that derivation with `createPlacement`), so it doesn't need to travel in the URL.

One real ordering subtlety, found and fixed rather than assumed away: a child component (`WorldMap`) mounts _before_ its parent's (`+page.svelte`'s) own `onMount` runs, so computing the restored viewport inside `onMount` would be too late to seed `WorldMap`'s initial `center`/`zoom` — it reads `location.hash` at the parent's top-level script instead (guarded for SSR/prerendering, where top-level script does run but `location` doesn't exist, same reasoning as an existing `onDestroy` guard elsewhere in the codebase).

Verified directly against the real rendered app, not just the unit tests: placed two regions, dragged one, rotated it, and panned/zoomed the map; the resulting URL, opened fresh in a brand-new browser context (simulating a genuinely shared link), reproduced a pixel-identical view — same regions, same colours, same dragged position and rotation, same viewport. Also confirmed: a fresh visit with no hash at all behaves normally; a hand-typed garbage hash doesn't crash the page; and removing the last placed region cleans the hash back out to a plain URL rather than leaving `{"v":1,"p":[]}` behind.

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

**✅ Done (milestone 5).** Implemented in `src/lib/projection.ts` (pure, dependency-free Mercator math — `toMercator`/`fromMercator`/`scaleCorrectionFactor`/`repositionGeometry` — kept framework-agnostic specifically so it has direct unit tests, `src/lib/projection.test.ts`, independent of any rendered map) and `src/lib/geometry.ts` (the shared antimeridian-safe bounding-box/centre logic, also unit-tested). Each `Placement` carries a `homeCenter` (fixed at placement time — its real position, and the latitude its true size is anchored to) and a `currentCenter` (moves as it's dragged); `WorldMap.svelte` always renders a placement through `repositionGeometry(geometry, homeCenter, currentCenter)`, so an undragged placement (where the two are equal) needs no special-casing — it's just an identity transform.

Scaling is centred on the shape's own bounding-box centre (not the cursor/touch point, matching thetruesize.com's own behaviour per the note this replaces) — a drag preserves wherever on the shape the user actually grabbed it (the shape moves by the same delta as the cursor, it doesn't snap its centre to the cursor on pickup), implemented by tracking the cursor's own Mercator-space delta from drag-start and adding it to the placement's centre at drag-start.

Verified directly, not just unit-tested: dragging a country (Kenya, home near the equator) north made its on-screen pixel area grow ~3.9x, and dragging it back south shrank it again — confirmed by screenshot pixel analysis against the map's actual rendered output, with the shape staying clean and undistorted throughout (no artefacts, no broken geometry).

**Performance decisions, now that framerate is a stated priority:**

- ✅ Drag updates go through `requestAnimationFrame`, coalesced to at most one geometry update per frame — a raw `pointermove`/`mousemove` can fire far more often than the screen can show, so updates in between are simply dropped in favour of the latest one.
- ✅ Only the actively-dragged placement is retessellated/re-sent to MapLibre each frame, not the whole placed-regions set: it lives in its own GeoJSON source (`dragging-region`) for the duration of the drag, separate from the main `placed-regions` source holding everything else, which is left untouched until the drag ends. `setData()` retessellates everything in a source, so without this split, every drag frame would redo that work for every _other_ placed region too — a cost that only grows with how many regions are on screen, independent of which one is actually moving.
- ✅ The onDrag callback (which commits a new position into the app's own `placements` state, for the region list, future URL-state, etc.) is only called once, at drag end — not per frame — so a drag in progress doesn't also churn Svelte's own reactivity on every frame.
- **Country data resolution (§11 #1): ✅ resolved.** `scripts/build-regions.mjs` now runs the assembled country set through `mapshaper`'s topology-aware simplification (keeping shared borders between adjacent countries matched, no gaps introduced) down to 10% of its points — confirmed this doesn't visibly hurt even a long, coastline-heavy case (Chile) at the whole-world comparison scale this app is for, while cutting the data to ~12k vertices total (from ~72k) and the file to ~210KB (from ~1.08MB).
- **Early perf spike: done, with an important finding.** Dragging Russia (the largest, most complex country in the dataset, ~6,900 points before simplification) with six other large countries also placed was measured, in this project's own sandboxed cloud session (software-rendered WebGL — confirmed via `WEBGL_debug_renderer_info`: Chromium/SwiftShader, no real GPU), at a disappointing ~11-15fps. Investigated rigorously rather than assumed: the same slowdown appeared when just panning or zooming the map with _no_ regions placed at all, and the drag code's own actual per-frame JS work (the Mercator transform + the single `setData()` call) measured at 3-11ms via direct in-page instrumentation — comfortably inside a 60fps budget on its own. That isolates the bottleneck to this sandboxed environment's lack of GPU acceleration, not this project's own code or data. The simplification above, and the source-splitting above, are both still worth keeping regardless (smaller download, less tessellation work, which matters most on a real but weaker device — older/integrated/mobile GPU — that this sandboxed environment can't represent) — but **real-device testing (an actual desktop/mobile browser with hardware WebGL) is still needed to confirm end-to-end framerate**, and is flagged here rather than silently assumed.

**Decided:** MapLibre GL JS, not Leaflet — reversing the earlier Leaflet-by-preference call now that framerate is the explicit deciding factor (same basis as the tile/rendering stack in §5). MapLibre renders via WebGL (GPU-accelerated), where Leaflet's overlay rendering — even with its Canvas renderer — is CPU-bound 2D Canvas/DOM work; for a site whose entire point is smooth, continuous dragging of (sometimes large, detailed) shapes, MapLibre's rendering model is the better fit on the metric that now matters most. This does mean giving up Leaflet itself (familiarity, and that it's what thetruesize.com uses) in favour of the framerate win. See §5 for how it gets its tiles without compromising the privacy stance.

**✅ Done: rotation.** `rotateGeometry` (`src/lib/projection.ts`) is a pure 2D rotation in the same Mercator-projected space as `repositionGeometry` (not raw lng/lat degrees — rotating in degree-space wouldn't match what's drawn, since Mercator's y-axis isn't linear in latitude), applied _after_ positioning, around the shape's own (already-moved) current centre — so it's strictly cosmetic orientation on top of the true-size transform, never affecting the area the comparison depends on. Confirmed by direct unit tests (round-trip at 360°, distance-from-centre preserved across a rotation) and, more importantly, by rendering: dragging a long thin country (Chile) through a 90° wheel-rotate transposed its on-screen bounding box exactly (33×192px → 192×33px) with its pixel-area count unchanged.

Each `Placement` carries a `rotation` (degrees, default 0). Two input paths, chosen per the user's explicit request to use the wheel on desktop and two fingers on touch, each confirmed working end-to-end against the real rendered map:

- **Wheel** (hover + scroll): coarse fixed 10°-per-tick steps, as decided in §3 — proportional-to-scroll-delta was deliberately not implemented. Requires hovering directly over the placed region (hit-tested via MapLibre's `queryRenderedFeatures`); scrolling anywhere else still zooms the map untouched. Since the `wheel` event has no native "gesture end" the way mouse/touchend does, a wheel-rotate session is closed by an idle-timeout debounce (250ms of no further wheel ticks over that region) rather than an explicit end event — confirmed this correctly finalizes even when the user switches to wheel-rotating a _different_ region before the timeout fires (the first region's in-progress rotation commits before the second starts).
- **Two-finger touch**: both fingers' identifiers are tracked explicitly across `touchmove` so the rotation angle stays correct even with an incidental third finger; if a second finger joins mid-single-finger-drag, the drag's position is committed first and rotation then starts from there (chosen over discarding the drag or snapping back, as the less surprising behaviour). A two-finger gesture that doesn't land on any placed region is left alone entirely, falling through to MapLibre's native pinch-zoom — confirmed this still works normally.

Shares the same performance architecture as drag (below): rotating a region pulls it into its own `dragging-region` source for the gesture's duration and merges it back on commit, via three small helpers (`beginInteraction`/`updateActivePlacement`/`endInteraction`) extracted to be common to both drag and rotate, rather than duplicating the split/merge logic a second time.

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
- **✅ Fixed: Antarctica's shape, in two layers.**
  1. _Coastline detail._ `@geo-maps`' Antarctica flattens its entire southern edge into one straight line across all 360° of longitude at -85.05° (confirmed directly: only 11 of its 690 points even sit there, but they span the full width), which rendered as a crude rectangular slab rather than Antarctica's actual coastline — confirmed live, and it looked clearly wrong, not just a minor simplification artefact. This is a narrower, Antarctica-specific case of the one concrete exception to the "no Natural Earth" line just above: `scripts/build-regions.mjs` swaps in Antarctica's shape specifically from `world-atlas` (Natural Earth 1:10m) instead, found by its ISO numeric code (`010` — not alpha-3 like the rest of this dataset) since `world-atlas`'s own Arctic defect (§5) is confirmed unrelated and absent from its Antarctica entry (checked directly: clean bounds, and `mapshaper -clean` found only one tiny, harmless sliver to drop, nothing like the Arctic gap).
  2. _Shape, not just detail._ That alone wasn't enough — reported live: even with accurate coastline data, the result still wasn't right, because Antarctica's real shape is roughly a disc centred on the pole, and Web Mercator (which this app's whole rendering model depends on) fundamentally cannot depict that — it draws longitude lines as parallel verticals that never converge, so the real area around a pole gets stretched into a band across the full width of the map. This is true of every Mercator-based map, not a defect either dataset introduces. Given a straight choice between leaving it stretched, dropping Antarctica entirely, or a "special polar treatment", we built the third: `rotatePolarShape()` in `scripts/build-regions.mjs` rigidly rotates the real coastline (preserving its true shape and proportions exactly, since a sphere rotation is a distortion-free isometry) from around the real south pole to around an ordinary point, `ANTARCTICA_FAKE_POLE` (-60°, 0°), chosen empirically with margin across all 179 source rings — not just the main landmass, since several small nearby islands sit at bearings that would otherwise overshoot past the real pole and wrap to the wrong side. The result is plain GeoJSON in the exact same format as every other country, so nothing downstream needed to change: confirmed live, it renders as a recognisable, roughly circular disc with the Antarctic Peninsula clearly visible, sits entirely in open ocean with no confusing overlap with the basemap's own (still Mercator-stretched) far-south rendering, and drags/rescales through the completely unmodified mechanic exactly like any other country.

### 6b. Seas, oceans, large lakes

- Oceans and lakes: Natural Earth also ships physical-vectors layers for oceans and lakes (`ne_*_ocean`, `ne_*_lakes`), so the same pipeline/source can likely cover large lakes and the major oceans without a second dataset.
- Seas are the harder case: a "sea" (Mediterranean, North Sea, Sea of Japan, ...) isn't a universally agreed-upon polygon the way a country border is — it's a named, commonly-understood-but-fuzzily-bounded part of an ocean. The standard reference for this is the IHO's "Limits of Oceans and Seas" (as digitized by [marineregions.org](https://www.marineregions.org/)/VLIZ, the "IHO Sea Areas" dataset) — free to use, but a different source, license, and geometry convention than Natural Earth, so it's a separate integration, not a free extension of §6a.
- **Open question (blocking, needs a decision before §6 work starts):** confirm marineregions.org's IHO Sea Areas as the seas source (license terms, attribution requirements), and confirm whether Natural Earth's ocean/lake layers are detailed enough for the "large lakes" use case or whether a dedicated lakes dataset (e.g. HydroLAKES) is needed for anything beyond the handful of largest lakes.
- Once sources are settled, all kinds likely still get unified into one internal shape format (GeoJSON/TopoJSON + a common `{id, name, kind, geometry}` record) so search/placement/drag code doesn't need to care which dataset a shape came from.

### 6c. Continents

- No separate shape dataset needed: a continent shape can be derived at build time by dissolving/unioning all countries that share a continent into one multipolygon, same source as §6a, just aggregated differently. **Needs revisiting now that §6a moved to `@geo-maps` instead of Natural Earth:** the original plan leaned on Natural Earth's own `CONTINENT` attribute per country, which `@geo-maps` doesn't carry (it ships only an ISO alpha-3 code) — so this now needs a separate country-code → continent lookup table added at build time (several small, well-known datasets/packages exist for this), not a free attribute read. Not yet implemented.
- Fixed list of 7 (see the continents note in §3) rather than a searchable long tail, so this is also simpler on the search/UI side than countries or seas.
- **Decided:** include Antarctica as a placeable continent, same as the other six. It will need the same polar-rotation treatment as the country-level shape (§6a) once continents are actually built, for the same reason — a continent-level dissolve of the raw (unrotated) country shapes would reintroduce the Mercator pole-stretching the country fix solves.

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

- **✅ Touch drag: done, verified directly.** MapLibre dispatches touch interaction as its own `touchstart`/`touchmove`/`touchend`/`touchcancel` events, distinct from the mouse events — these weren't wired up at all initially (an oversight caught by a direct question about phone use, not by testing), so dragging simply didn't respond to touch until added. A single finger starts/continues a drag the same way a mouse does; a second finger joining mid-drag hands off to MapLibre's own native pinch/rotate instead of fighting it.
- **✅ Removal on touch: done, but needed its own fix.** Double-click-to-remove doesn't have a touch equivalent for free — confirmed directly that a real double-tap does **not** fire MapLibre's own `dblclick` map event (that handler only drives the library's internal double-tap-to-zoom, not the public event used elsewhere in this app). Double-tap-to-remove is implemented explicitly instead: two taps on the same placement within 400ms. Verified with a pure touch test (no mouse involved at all) that this correctly removes a region.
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
5. **Drag + correction**: ✅ the latitude scale-correction math (§4), unit-tested (`projection.test.ts`, `geometry.test.ts`), and wired into real click-and-drag interaction with `requestAnimationFrame` throttling and a source-split for performance (§4). Verified directly against the real rendered map, not just the unit tests: dragging a country north/south visibly grows/shrinks it correctly, and it stays draggable/removable afterwards. Real-device (hardware-GPU) framerate confirmation still outstanding — see the perf-spike note in §4.
6. **Multiple regions**: ✅ placing several at once (any mix of kinds), each removable, done ahead of schedule alongside milestone 4 (see §11 item 3). Dragging also works correctly with several placed at once, verified directly (milestone 5).
   6a. **Rotation**: ✅ wheel (desktop, hover + scroll, coarse 10° steps) and two-finger touch (mobile) rotation of a placed region, purely cosmetic and layered on top of the drag/scale-correction transform (§4). Added ahead of schedule, between milestones 6 and 7, at explicit request. Verified directly against the rendered map for both input methods, plus the wheel target-switching and touch-drag-then-rotate edge cases, and a full regression pass confirming drag/remove/double-tap still work.
7. **URL state**: ✅ placed regions, their positions/colours/rotation, and the map viewport encode/decode to/from the URL hash, kept continuously in sync via `history.replaceState`, so the address bar is always already a shareable link. Verified directly: a URL captured mid-interaction, opened fresh, reproduces a pixel-identical view.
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
