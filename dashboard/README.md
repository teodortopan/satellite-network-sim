# The dashboard

A web page that shows the simulator's Starlink-like network on real orbital data. Its design and
every word of its tours are in
[docs/phase-7-redesign.md](../docs/phase-7-redesign.md); the four data pages were specified in
[docs/phase-5-dashboard.md](../docs/phase-5-dashboard.md) and the engine in the browser in
[docs/phase-6-playground.md](../docs/phase-6-playground.md).

- **The landing page** (`#explore`): a globe and one sentence, "From [London] to [New York] takes
  23 ms through 5 satellites". A visitor changes either place (by name, or by clicking the globe)
  and the routing program, compiled to WebAssembly, works out the route in the visitor's browser,
  in a Web Worker; its first minutes show while the rest is worked out. This is the one thing
  computed in the browser. It is vouched for by the engine check (`scripts/check-engine.ts`, part
  of `scripts/ci.sh dashboard`), which runs the same exported WebAssembly program the same way
  (`src/engine/run.ts`, `src/engine/from-csv.ts`) and holds it to the native routing program and
  to the saved runs; the browser test (`e2e/home.spec.ts`) checks that the page shows exactly what
  the worker returned. Until then a saved run plays. The address keeps the choice
  (`#explore?from=Lagos,6.4452,3.3896&to=...`), so a run can be shared.
- **Five tours** (`#why`, `#broken-satellite`, `#changing-path`, `#one-network`,
  `#many-failures`): six or seven steps each, a question and a few sentences per step, the picture
  on the same globe. Words with a dotted line open their meaning. "Show me the data" opens the
  numbers, the settings and what is assumed.
- **Four data pages** (`#failure`, `#route`, `#constellation`, `#resilience`): the full charts
  and tables behind the last four tours.

Of the saved runs nothing is simulated in the browser: the page loads files the engine wrote,
moves satellites between saved positions (spec 4.3 of Phase 5) and formats numbers.

Vite, strict TypeScript, three.js for the globe, uPlot for the charts, no UI framework.

## The data

The page reads `public/data/`, which is built, not committed:

```sh
# From the repository root, inside the CI image (the engine must be built):
python3 python/export_dashboard.py --small   # seven minutes, for tests (about 30 s)
python3 python/export_dashboard.py           # two hours, for the real site (about 2 min on 4 cores)
python3 python/check_dashboard_data.py       # compares every exported number with the engine
```

The files and their fields are described in [data-format.md](data-format.md). The export also
keeps the engine's CSV files in `results/dashboard/<small|full>/`; the browser test reads them.

The page loads `manifest.json` first, refuses any file whose size is not the manifest's, and
checks the shape of every JSON file (fields, types, index ranges) before drawing anything from
it. A refused file is named on the page with the reason.

## Commands

Run in this directory, with Node 22:

```sh
npm ci              # install exactly the versions in package-lock.json
npm run dev         # local server with reloading, at http://localhost:5173/
npm run typecheck   # tsc, strict, for the page and for the test and config files
npm run lint        # ESLint (typescript-eslint, strict, type-checked), no warnings allowed
npm test            # unit tests (Vitest)
npm run build       # the static site in dist/, data included, relative paths only
npm run preview     # serve dist/
npm run e2e         # browser test (Playwright, headless Chromium) against dist/
```

`npm run e2e` needs a build made with the data in `public/data/` and the engine's CSV files of
the same export in `results/dashboard/<mode>/` (or set `SATSIM_RESULTS` to their directory). It
stops at once with a message if `dist/data/manifest.json` is missing. With
`SATSIM_SCREENSHOTS=1` it also writes the report's screenshots to `docs/img/phase-5/` (one wide
shot per story, and the failure story on a phone). In `e2e/` there is one
file per data page, `home.spec.ts` for the landing page, `tours.spec.ts` for the numbers of the
tours, `plain.spec.ts` for whether a newcomer can read and walk the page, `greyscale.spec.ts` for
the colours and `idle.spec.ts` for drawing nothing while nothing changes. What they share is in
`e2e/helpers.ts`. Chromium comes from `PLAYWRIGHT_BROWSERS_PATH` (`/opt/pw-browsers` in the CI image); the version of
`@playwright/test` is pinned to match it.

`.npmrc` sets `legacy-peer-deps`: npm 10 fails with "Cannot read properties of null (reading
'edgesOut')" while resolving Vitest's optional browser peers. Every peer this project needs is
listed in `package.json`.

## Layout of `src/`

| Path | What |
|---|---|
| `main.ts` | Loads the manifest and the shared files, and shows what the address asks for: the landing page, a tour or a data page |
| `show.ts`, `show.css` | The screen the landing page and the tours share: one globe beside one card of words |
| `home/` | The landing page: the sentence with its two places, the parts of the trip, progress and problems (`home.ts`), its data drawer (`data.ts`) |
| `trip/` | The trip on screen and where it comes from: saved, or worked out by the engine for a dish at both ends and for a home customer (`journey.ts`), the parts of a path at a second (`path.ts`), the address, picked points and the sentence (`state.ts`) |
| `tour/` | What a tour is (`step.ts`), the player with its steps, clock and keyboard (`player.ts`), the marks tours share (`draw.ts`) |
| `tours/` | The five tours: each has its words, which take only numbers and are tested without a page, and what each step draws |
| `scene/` | The globe of the landing page and the tours: satellites, laser links, paths, dots that travel along them, crosses, place names (`scene.ts`, `along.ts`) |
| `data/` | The checks (`check.ts`), the loader with the size check (`loader.ts`), `manifest.ts`, the shared files (`common.ts`) |
| `clock/` | The clock's logic (`clock.ts`, no DOM) and its controls (`clock-view.ts`) |
| `globe/` | Interpolation (`interpolation.ts`), ECEF and latitude/longitude to the scene and back, for a click (`coords.ts`), the renderer and views (`globe-view.ts`), what is drawn (`layers.ts`), the shared satellite positions and links (`satellite-field.ts`), sites and routes in the scene (`paths.ts`), where the camera looks (`look.ts`), one globe in one element (`stage.ts`) |
| `charts/` | What every uPlot chart shares: the axis look, a chart that follows its element's width, line charts with a legend that reads the values under the cursor |
| `ui/` | Shared controls: one-of-several buttons, switches, drop-down lists, the frame loop (`controls.ts`), the words with a meaning (`definitions.ts`), the data drawer, the bar of a trip's parts |
| `stories/` | The data pages: `story.ts` (the interface), `index.ts` (the registered ones), one folder each |
| `engine/` | The routing program in WebAssembly: one run (`run.ts`), its output to the route story's types (`from-csv.ts`), the manifest's `engine` block (`settings.ts`), the Web Worker that runs it (`worker.ts`, `protocol.ts`) and the page's side, which downloads and compiles once and runs one request at a time (`client.ts`) |
| `data/places.ts` | `places.json`, the places a visitor can search |
| `ui/place-search.ts` | The place box: a combobox with suggestions (name prefix, then word start, then anywhere; accents and case ignored; larger places first) |
| `stories/failure/` | One failure, three reactions (spec 4.5) |
| `stories/route/` | A route through time (spec 4.6) |
| `stories/constellation/` | The constellation (spec 4.7) |
| `stories/resilience/` | The network falling apart (spec 4.8) |
| `format.ts`, `theme.ts`, `styles.css` | Number formatting, the greys and the style of every series, the page's look |
| `ui/marks.ts` | The dot shapes and line styles drawn on a chart's canvas and as the swatch beside a name |

Each story folder has `data.ts` (its file, read and checked), `state.ts` (what is shown at a time
or for a menu choice: lookups only), their unit tests on a hand-made `fixture.ts`, and
`index.ts` (the view). The data pages are black, white and greys only; the landing page and the
tours have one accent colour besides, for what the words are about (`ACCENT` in `theme.ts`;
`e2e/greyscale.spec.ts` checks every pixel's hue). Each routing strategy, laser pattern, kind of failure, reaction mode
and shell has one style in `theme.ts` (a grey, a line width and dash pattern, a dot shape), used
alike on the globe, in the charts and in the swatch beside its name; a dropped route is dotted
and dimmer, a failed element is a cross, a satellite with the news a ring. The clock bar sits in
the page flow right below the globes, never over them.

A story implements `Story` in `stories/story.ts` and is added to `STORIES` in
`stories/index.ts`. A tour is added to `TOURS` in `tours/index.ts`, which also says which data
page belongs to it.

The three lanes of the failure story are three views of one WebGL renderer: one canvas behind
the lanes, each lane's globe drawn into its own viewport with the scissor test. One WebGL
context, one upload of the 8,395 satellite positions per frame, and one camera and set of
controls, so the lanes always show the same region.

`globe/interpolation-reference.json` is written by `python/make_interpolation_reference.py`
with the data check's own interpolation; the unit test holds the page's interpolation to it.

## Licences of bundled data

- Land outlines: [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:110m
  land, public domain, through the npm package `world-atlas` 2.0.2 (ISC licence,
  Mike Bostock), bundled into the page.
- Place names: [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:10m
  populated places (v5.1.2), public domain, exported as `places.json`.
- three.js (MIT), uPlot (MIT) and topojson-client (ISC) are bundled into the page, and the
  typeface B612 (SIL Open Font License 1.1) through `@fontsource/b612`.

The page loads nothing from other sites and has no trackers or cookies. The engine's
program is loaded from the page's own data directory and imported from a `blob:` URL.
