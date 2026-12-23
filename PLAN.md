# True Size Of — Plan

A privacy-respecting, ad-free reimplementation of [thetruesize.com](https://thetruesize.com), as a static site on GitHub Pages.

## 1. Goal

Let a user pick a country, see it rendered on a world map in a random colour, and drag it anywhere on the map. As it moves, its on-screen shape/size is corrected so it still represents its *true* relative size at that latitude (countering the distortion inherent in flat map projections) — the core "aha" of the original site (Greenland isn't actually bigger than Africa; Japan is about as long as UK-to-Spain).

No ads, no trackers, no analytics, no account, no backend. Everything ships as static files.

## 2. Non-goals (for now)

- Not trying to clone every feature of thetruesize.com (saved comparisons, embeds, etc.) — just the core compare-by-dragging experience.
- Not building a general-purpose GIS tool.
- Not supporting sub-national regions (US states, etc.) in v1 — countries only.
- Not optimizing for every historical/disputed-territory edge case on day one (see Open Questions).

## 3. Core features (MVP)

1. Full-viewport world map.
2. A search box (country name, maybe ISO code) that adds the selected country's outline to the map in a random colour.
3. The outline is draggable anywhere on the map.
4. While dragging, the shape is continuously re-scaled so its apparent size reflects true relative size at its current latitude, not just a naive re-projection.
5. Multiple countries can be placed/dragged at once, for side-by-side comparison.
6. A way to remove a placed country (click to deselect + delete, or a small "x").
7. Works on both desktop (mouse) and mobile/tablet (touch).

### Likely v1.1+ (not blocking first release)
- URL state (share a comparison via query string: which countries, where positioned).
- Toggle for projection (Mercator vs. an equal-area option) to show *why* the distortion happens.
- Keyboard-accessible alternative to drag (arrow keys to nudge a selected shape).
- Dark mode.

## 4. The hard technical part: how dragging-with-correction actually works

This is the whole point of the site, so it's worth being explicit about the mechanism before writing code.

- The base map uses a standard web map projection (Web Mercator is the easy/default choice — it's what every slippy-map library speaks natively).
- Web Mercator inflates area as you move away from the equator, by a factor of roughly `1 / cos(latitude)` (the "scale factor" at a given latitude).
- The trick: when a country shape is drawn at its *true* (original) location, render it at native map scale. When it's dragged to a *new* latitude, scale the shape's geometry by the ratio of scale factors between the original latitude and the new latitude (`cos(originalLat) / cos(newLat)`, roughly — needs the exact Mercator derivation, not just a naive cosine, to be accurate), centered on the drag point. That correction is what makes a country "shrink" as you drag it toward the poles and "grow" as you drag it toward the equator, cancelling out Mercator's distortion so relative sizes stay visually true no matter where on the map two shapes sit.
- This means we're not really "moving" GeoJSON and reprojecting from scratch each time (expensive, and raw equal-area reprojection of a dragged shape doesn't actually look like a sensible "I moved this here" — it would deform in ways that look wrong). We're taking the *already-projected* screen geometry and applying a scale correction as a function of latitude. That matches what thetruesize.com actually does.
- Implementation detail to pin down: do we scale around the shape's centroid, or around the cursor/touch point? (thetruesize.com scales around the shape's own center as it's dragged — worth confirming by testing against the original before committing.)

**Open question for discussion:** build this on top of Leaflet (battle-tested slippy map, easy tiles/zoom/pan, this is what the original uses) vs. a lighter custom approach with D3-geo or plain canvas (full control, no tile dependency, could be more "privacy by default" since we're not pulling tiles from a third party every pan). See §6.

## 5. Map tiles & privacy

The map itself needs *something* to render land/ocean/borders. Options, roughly in order of "most privacy-friendly":

1. **Self-hosted static base layer**: pre-render/bundle a simple world land/ocean/graticule layer (e.g. from Natural Earth data) as vector or a small set of static image tiles, served from GitHub Pages itself. No third-party requests at all, works offline once loaded, but we lose "real" zoomable slippy-map tiles (streets, labels at every zoom level) — arguably fine, since the use case doesn't need street-level detail, just coastlines/borders.
2. **Third-party tile provider with a privacy-respecting policy** (e.g. CARTO's free basemaps, or OpenFreeMap / Protomaps self-hostable tiles) — still an external request per tile, but no tracking payload, no cookies, no analytics beacon. Protomaps in particular can serve a *single static PMTiles file* from GitHub Pages with no server at all, which fits "static site" well.
3. Mainstream tile providers (OSM standard tiles, Mapbox, Google) — avoid: usage policies, rate limits, and/or tracking are a bad fit for "privacy focused."

**Recommendation to discuss:** Protomaps + PMTiles (self-hosted single file, no server, no third-party runtime calls) or a self-bundled Natural Earth land/ocean layer if we want to guarantee *zero* network requests beyond GitHub Pages itself. Leaning toward the latter for a v1 given we don't need street detail — worth confirming.

## 6. Country shape data

- Source: [Natural Earth](https://www.naturalearthdata.com/) (public domain) is the standard choice for this kind of thing — comes in multiple resolutions (1:10m / 1:50m / 1:110m), has a sensible country list, permissive license, and is what most "compare country sizes" projects use. Alternative: [geoBoundaries](https://www.geoboundaries.org/) (also open, slightly different disputed-territory handling).
- We'll pre-process the source shapefiles into a single simplified GeoJSON/TopoJSON bundle at build time (not shipped raw) — simplify geometry for file size and drag performance, keep enough detail to be recognisable.
- Need a name → ISO code → geometry lookup for the search box (e.g. ISO 3166-1 alpha-2/alpha-3 + common names, so "UK"/"United Kingdom"/"Great Britain" all resolve).
- **Open question:** how to handle disputed territories / multiple names for the same place / micro-states with tiny geometry that's hard to grab and drag. Probably: ship Natural Earth's own country list as-is for v1, revisit specific disputes only if they come up.

## 7. Tech stack (proposal)

- Plain TypeScript + Vite (static build, no framework needed for this scope — it's a handful of interactive map components, not an app with routing/state-heavy UI).
- Mapping: Leaflet (if we go the tile-based route) or D3-geo + Canvas/SVG (if we go the fully self-hosted/no-tiles route) — decision depends on §5/§6.
- No build-time or runtime analytics, no CDNs that aren't the chosen map-tile/font provider (and ideally not even those — self-host fonts too).
- GitHub Actions workflow: build → deploy to `gh-pages` branch / GitHub Pages, on push to main.

## 8. Privacy posture (the actual point of this project)

- No analytics (no GA, no Plausible-via-script, nothing). If we ever want usage insight, it'd have to be privacy-preserving and off by default, not a given.
- No ads, no affiliate links, no third-party embeds.
- No cookies, no localStorage beyond pure UX convenience (e.g. remembering last map view) — and even that should be clearly optional/stated.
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

1. **Map base layer**: self-hosted static land/ocean layer vs. Protomaps/PMTiles vs. another tile source? (§5)
2. **Rendering tech**: Leaflet vs. D3-geo/Canvas? Depends on #1.
3. **Country data source & resolution**: Natural Earth 1:50m vs 1:110m (file size/performance vs. detail), and how to handle disputed territories/micro-states.
4. Multiple simultaneous countries on screen — any limit? Any UI for listing/managing what's currently placed (besides clicking each one)?
5. Should placed countries persist across a page reload (e.g. via URL hash) for shareability, or is each session throwaway by design (simplest, most private default)?
6. Any branding/naming — is "truesizeof" (per the repo name) the public-facing name, distinct enough from the original to avoid confusion, or do we want a clearly different name/visual identity?
7. License for the project itself (repo currently has a LICENSE file — worth confirming it says what we want, e.g. MIT, and that it's compatible with the Natural Earth data license for redistribution).

## 12. Rough milestones

1. **Scaffold**: Vite + TS project, GitHub Pages deploy workflow, empty full-viewport map rendering with chosen base layer.
2. **Static country layer**: country GeoJSON bundle built/pipelined in, one hardcoded country rendered on the map.
3. **Search**: search box wired to the country list, selecting one places it in a random colour at its true location.
4. **Drag + correction**: implement and verify the latitude scale-correction math; drag one country around and confirm it matches thetruesize.com's behaviour on known comparisons.
5. **Multiple countries**: support placing/dragging several at once, remove/reset.
6. **Polish**: mobile/touch, accessibility pass, privacy note, favicon/branding, README.
7. **Ship**: GitHub Pages live, README updated with link + screenshot.
