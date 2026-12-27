# Phase 7 plan: a faster page, a clearer page, faster runs

**Status:** approved 2026-12-27 with both of its open choices decided: `whole-interval` on the
landing page and in "Try it" (1e), and one accent colour for the active route or a failure (2).

## Context

A measuring session on 2026-12-27 looked at the engine, the runs, CI and the published page
(`main` at `7d15c40`). It found:

- **The page downloads far more than it needs.** 14.3 MB before anything can be used, 11.1 MB
  of it two hours of satellite positions. The landing page plays 10 minutes.
- **The page is hard to follow.** Too much at once, terms with no explanation, and a landing
  page that often reads "no connection".
- **The engine repeats work and uses one core.** The language is not the problem.
- **Phase 4's 3,326 runs work out the same satellite positions again and again.**
- **CI takes about 10 minutes,** most of it in two jobs.

The engine stays in C++. Rust and C were timed on the two heaviest calculations. Better C++
beat both on the path search. Rust was about 15% faster on satellite positions, but its last
digits differ from the published SGP4 cases.

## Terms

- **Planner `start`:** picks routes from the positions at the start of each 15 s interval. It
  does not know that a link is about to drop, so routes break between plans.
- **Planner `whole-interval`:** uses only links predicted to stay up until the next plan. It
  assumes the orbit predictions are exact.
- **Position chunk:** one file with a few minutes of satellite positions.
- **Byte-identical:** two output files with no difference at all.
- **Thread pool:** a fixed set of threads that share the work of a loop across cores.
- **Data race:** two threads touching the same memory with no order between them. The result
  can change from run to run.
- **ThreadSanitizer (TSan):** a compiler mode that finds data races while tests run.

## Targets

All on the machine type of the baseline (4 cores at 2.1 GHz, Chromium without a graphics
card), measured again after each unit. A target that is missed is reported as missed.

| What | Baseline | Target |
|---|---|---|
| Landing page usable, 4G (9 Mb/s) | 14.3 s | 3 s or less |
| Landing page download | 14.3 MB | 2.5 MB or less |
| Press "Show the route" to the first route, first time, no network limit | about 13 s | 3 s or less |
| Drawing while paused and untouched | every frame | none |
| Two-hour route run, 4 cores | 210 s | 100 s or less |
| "A whole region fails" run, one core | 18.6 s | 13 s or less |
| Phase 4's full set of runs, 4 cores | about 2.7 h | half or less |
| CI on a push, caches warm | 9.6 min | 6 min or less |

The two engine targets were reached by a prototype whose output was byte-identical on every
run compared. The prototype has not been through the tests, the sanitizers or the validators,
so it is a guide and is not merged as it is. The page, Phase 4 and CI targets are estimates.

## Order

```
0 measuring script
└─ 1 page quick wins ──── 2 redesign (mockup, approval, build)
└─ 3 engine ───────────── 4 shared work across Phase 4 runs
└─ 5 CI
6 report
```

Units 1, 3 and 5 do not depend on each other. Unit 2 builds on the loaders of unit 1, and
unit 4 on the engine of unit 3. The work goes in the order 0 to 6, one commit per row below.

## 0. Measuring script

`dashboard/scripts/measure-page.ts`: loads the built page from a local compressing server at
a set network speed, and prints download size, time to usable, time to the first on-demand
route and frames drawn while paused. Run by hand, not in CI, because times on a shared
machine are too noisy to pass or fail on. Done when it reproduces the baseline above.

## 1. Page quick wins

| # | Change | Main files | Done when |
|---|---|---|---|
| 1a | **Positions in 10-minute chunks.** The page loads the chunk it is showing, then the next one in the background. The clock waits, with a plain message, if a visitor jumps to a chunk that has not arrived. Neighbouring chunks both hold the sample where they meet, so that no moment needs two files (today the format allows each sample once) | `python/export_dashboard.py`, `python/check_dashboard_data.py`, `dashboard/data-format.md`, `src/data/common.ts`, `src/data/manifest.ts`, `src/globe/satellite-field.ts`, `src/clock/` | The landing page fetches one chunk before it is usable; a browser test jumps to the end of the window and sees the right positions; the data check covers every chunk |
| 1b | **One file per route direction** in place of the single 6.4 MB `story-route.json`, plus a small index file | the export, the data check, `src/stories/route/data.ts`, `scripts/check-engine.ts` | A story loads only the direction on screen; every number is still checked |
| 1c | **No drawing while nothing changes.** A frame is drawn only when the clock runs, the camera moves, the window changes size, data arrives or a control is used | `src/ui/controls.ts`, `src/globe/stage.ts`, each story | A test counts zero draws in two seconds of pause and at least one after each of those events |
| 1d | **The first route early.** The worker hands over rows as the engine writes them. The page shows the route as soon as the first plan is complete and lets the clock run only as far as the rows go | `apps/routing_wasm/main.cpp`, `src/engine/`, `src/stories/explore/` | The rows handed over, joined, equal the final CSV; Cancel works at any point; a failed check at the end of the run still shows as an error |
| 1e | **Planner `whole-interval`** on the landing page and in "Try it" | the export, `src/stories/explore/`, `scripts/check-engine.ts`, `docs/phase-6-playground.md` 3.2 | See below |

**On 1a.** Files stay 32-bit floats at first. If one chunk with the rest of the landing page
is still over the target, positions are also packed as whole numbers of 10 m steps (measured:
2.1 MB for the two hours, against 11.1 MB). The export and the page would then undo the
packing with whole-number arithmetic only, so that both get the same digits, and the data
check would require every unpacked value to be the engine's value rounded to 10 m. The limit
of 1 km on the interpolation error (Phase 5 spec, 6.2) stays as it is.

**On 1e.** Measured in the browser on New York to London over 10 minutes: 0 of 1,202 rows
without a connection for each of the three rules, against 202 to 220 with `start`. The run
took 13.0 s against 12.4 s and 58 MiB of memory against 33. The landing page's saved run
becomes a separate 10-minute run with this planner, because the route story keeps `start`:
comparing the two planners is part of what that story shows. The engine check then holds the
WebAssembly program to both saved runs. The page says, in one sentence, that this planner
assumes perfect predictions.

## 2. Redesign

What a newcomer meets today: 460 to 780 words a page, up to 24 controls, three routing rules
before the page has said what a route is, and on a phone no globe on the first screen.

**What it becomes:**

- **Landing page:** a large globe, one route, one sentence such as "21 ms, through 4
  satellites", and the two place boxes. One routing rule, the fastest. Comparing rules moves
  to its story.
- **Stories as short tours:** one idea per step, one or two sentences, Next and Back. The
  globe and the clock move to what the step talks about. The last step opens the story to
  free exploring.
- **Terms explained where they stand:** a tap or a key press on an underlined word opens a
  one-sentence definition. All definitions live in one file, `src/ui/words.ts`.
- **Charts, tables, settings and sources behind "Show me the data".** Nothing measured is
  removed.
- **Phone first:** the globe and the sentence fit on the first screen.

| # | Step | Done when |
|---|---|---|
| 2a | **Mockup**, clickable, of the landing page and one tour (the failure story, the hardest), at desktop and phone size, with real numbers | **The owner approves it. Nothing below starts before that** |
| 2b | **Spec** `docs/phase-7-redesign.md` from the approved mockup: every page, every tour step's words, the word list | The owner approves the words |
| 2c | Shared parts: the tour, the definitions, the data drawer | Unit tests; everything works by keyboard; a test fails on a listed term that has no definition |
| 2d | Landing page | The browser tests below |
| 2e | Tours, one commit each: failure, route, constellation, resilience | The numbers shown still equal the engine's; the tour's steps are tested |
| 2f | Remove code and styles nothing uses any more | Lint and build clean, the page's download not larger than after unit 1 |

**Tests that change.** `e2e/plain.spec.ts` checks today's folds and legends. It is rewritten
in 2d and 2e to check the new rules: the globe and the sentence on the first screen at
1440x900 and 390x844, at most 60 words and 6 controls visible before the visitor acts, and
every listed term with its definition. The checks that compare numbers with the engine stay.

**Colour:** black, white and greys, as Phase 6 decided, plus one accent colour for the active
route or a failure. The test that fails on any hue then fails on any hue but the accent.

## 3. Engine

Every row is held to the same rule: **the output CSVs are byte-identical to `7d15c40`** for a
fixed set of runs (both models, all four strategies, both planners, failure runs of each
kind), with one thread and with four.

| # | Change | Main files | Done when |
|---|---|---|---|
| 3a | The Earth's rotation worked out once per time step, not once per satellite | `src/topology/positions.cpp`, `src/frames/` | Same positions to the last bit in a test |
| 3b | Faster path search: a cheaper comparison key, buffers reused between searches | `src/network/shortest_path.cpp`, `src/network/paths_to.cpp` | A test on random networks compares every tree, ties included, with a plain version kept in the tests; the WebAssembly build is not slower |
| 3c | Failure runs work out two satellites, not all 8,395, to answer one question about one link | `apps/failures/geometry.cpp` | The same link states either way in a test |
| 3d | Thread pool: positions, ground links and the per-city searches across cores, with a `--threads` option | new `include/satsim/parallel/`, `src/topology/`, `apps/` | Same output for 1, 2, 4 and 7 threads; TSan clean; an exception in a worker reaches the caller |
| 3e | The export runs with all cores | `python/export_dashboard.py` | Data check green; export time measured |

- **Default is one thread.** The runners already start several programs at once, and four
  programs with four threads each would be slower. The export and hand runs ask for more.
- **The WebAssembly build has no threads,** because GitHub Pages cannot send the headers they
  need. The pool is compiled out there.
- **TSan becomes a new step** of `scripts/ci.sh`, on the pool's tests and one small run.
- **Left alone:** the vendored SGP4 files, the compiler flags (2% at most) and the copy the
  wrapper makes before each SGP4 call. Removing that copy saves 12% of a step that 3d already
  spreads over the cores, and would make a propagator unsafe to share between threads.

## 4. Shared work across Phase 4 runs

Phase 4's 3,326 runs start only 10 different instants, 4 for most groups, under two models.

- The `failures` program gets a batch option: one file listing many runs with the same start,
  length and model. Inputs, satellite positions and ground links are worked out once and kept.
  Each run then does only its own failures. Laser link states are not shared, because each run
  has its own list of repair links.
- `python/run_phase4.py` groups its runs by window and hands each group over. `--reuse` keeps
  working run by run, and one failed run in a batch does not stop the others.
- **Memory** is measured first. If a full window for 4 programs at once does not fit in the
  computer's memory, the batch steps all its runs through the window together and keeps only the current steps.

**Done when** a test shows a batch and single runs give byte-identical files, and the whole
set has been run again and `docs/phase-4-data/` compares equal, run times aside. A difference
stops the work and goes to the owner. The committed results are not replaced to match.

## 5. CI

| # | Change | Done when |
|---|---|---|
| 5a | Compiler cache (`ccache` in the image, kept between runs by the workflow) for the test builds, the export programs and the WebAssembly build | A push that changes only the page rebuilds no C++ |
| 5b | clang-tidy (475 s) split over two jobs by file. Every file is still checked on every push | The two parts together list exactly the files of today; a planted fault in each part fails |
| 5c | The dashboard job (481 s) split: build, export and checks once, then the browser tests (243 s, one at a time today) in two jobs on that data | The two parts together run every test |

The logic stays in `scripts/ci.sh`, which takes a part number, so `scripts/check.sh` still
runs everything on one computer. No test is skipped and no retry is added.

## 6. Report

`docs/phase-7-results.md`: every target with its baseline and its measured value, what missed,
and new screenshots. The README, `CLAUDE.md`, `docs/ci.md` and `dashboard/data-format.md` are
brought up to date in the commit that changes what they describe.

## Rules for every unit

- A test first for each new behaviour. Planted bugs, never committed, prove the tests can fail.
- `scripts/check.sh` green before each commit. I read every diff, a subagent's included.
- No result is tuned to reach a target.
- Work stays on its branch. A pull request, a merge and a deploy each need the owner's yes.

## Risks

- **A thread bug that shows only sometimes.** TSan, the several thread counts and the
  byte-identical rule are there for this. If one cannot be explained, 3d is left out: in
  the prototype, 3a and 3b alone brought a 240 s route run from 10.5 s to about 8.8 s.
- **Showing a route before the run is checked** (1d). The physical checks finish with the run.
  Until then the page says it is still working, and a failed check replaces the route with the
  error.
- **A tour can look clear to the people who made it.** The mockup is approved first for that
  reason, and one person who has not seen the project trying it would tell more than any test.
- **Browser tests get slower or unreliable** when split or run on a machine without a graphics
  card. They keep asserting on the page's state, not on exact pixels.
