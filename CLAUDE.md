# satellite-network-sim

A simulator of a Starlink-like satellite network on real public orbital data.

On the owner's computer, global rules (workflow, commits, review, self-review)
load from `~/.claude/CLAUDE.md`. A cloud session never sees that file, so the
ones this project relies on are repeated under "Working rules" below.
Project-specific rules follow. The Phase 1 spec (`docs/phase-1-orbits.md`) has a
glossary of every orbital term used here.

## Stack

- **C++ (C++20, CMake, GoogleTest): the engine.** Orbit propagation, frames
  and time, topology, routing, failure simulation. All performance-sensitive
  work lives here.
- **TypeScript: the visual dashboard.**
- **Python: analysis, plots and validation.** Never the performance layer.

## Commands

- **`scripts/check.sh` is the single check command.** It builds the Docker
  image in `docker/Dockerfile` and runs every CI step inside it: C++ format,
  Python lint, ASan + UBSan tests with GCC and with Clang, `tsan` (ThreadSanitizer on the
  tests that use several threads), Valgrind,
  clang-tidy, `validate` (the `propagate` program against Skyfield on the
  committed snapshot), `validate-topology` (the `topology` program against an
  independent Python model on Hypatia's ideal shell), `validate-routing` (the
  `routing` program against an independent Python model on Hypatia's and the
  Bariloche paper's shells, `python/validate_routing.py`) and `validate-failures`
  (the `failures` program against an independent Python model on Hypatia's shell with
  a +Grid and a `three` plan, `python/validate_failures.py`) and `dashboard` (the routing
  program built as WebAssembly, the small export of real engine runs, the data check that
  compares every exported number with the engine's CSV files, the engine check that holds
  the WebAssembly program to the native one, then the page's type check, lint, unit tests,
  build and browser test).
  Exit 0 only if all pass.
  It needs only Docker on the host.
- `scripts/check.sh <step>` runs one step (`format`, `python-lint`,
  `asan-gcc`, `asan-clang`, `tsan`, `valgrind`, `tidy`, `validate`,
  `validate-topology`, `validate-routing`, `validate-failures`, `dashboard`, or its two halves
  `dashboard-build` and `dashboard-browser`; `dashboard-page` makes only what the browser test
  reads). `tidy 1/2` and `dashboard-browser 1/2` do half of
  the files or tests. Compiles are kept in `build/ccache`.
  Measured in a cloud session (x86-64, 4 cores, 2026-12-27): the full check takes
  about 35 minutes after a change to the engine. The browser test is the longest step (about
  10 minutes), then clang-tidy (about 8); the 871 sanitizer tests take under a minute with
  either compiler once built. Prefer `asan-clang` while iterating.
- `topology`, `routing` and `failures` take `--threads N` (default 1): the threads share the
  work of each step, and every output is byte-identical with any number.
- `failures --batch FILE` does many runs in one process and shares the snapshot, shells,
  positions and ground links between them; `python/run_phase4.py` hands its runs over that way
  (up to 1.8 GB per job, so give `--jobs 3` on a machine with 8 GB).
- `python/compare_spacex.py` (against SpaceX's trajectory files) and
  `python/plot_phase1.py` (the report's plots) are run by hand; the exact
  commands are in `docs/phase-1-results.md`. The same goes for Phase 2:
  `python/run_phase2.py` (the 12-hour runs and their summaries) and
  `python/plot_phase2.py`, with commands in `docs/phase-2-results.md`.
  Phase 3's published reproductions (`python/reproduce_routing.py hypatia|bariloche`)
  and the LENS comparison (`python/compare_lens.py`) are run by hand too; usage in
  each script's docstring.
  So are Phase 3's 15 real-data runs (`python/run_phase3.py`, about 30 minutes) and
  `python/plot_phase3.py`, with commands in `docs/phase-3-results.md`.
  The page's measurements (`dashboard/scripts/measure-page.ts`: download, load times at several
  network speeds, the first route after a press, drawing while paused) are run by hand on a
  built page.
  Phase 4's runs (`python/run_phase4.py`, about 3,300 short runs, about an hour and a half on 4 cores; `--reuse`
  picks up where a stopped run left off; failure files from `python/make_failures.py`), its
  two comparisons (`python/compare_failures.py`) and `python/plot_phase4.py` are run by hand
  as well, with commands in `docs/phase-4-results.md`.
- The dashboard (`dashboard/`, specs `docs/phase-5-dashboard.md`,
  `docs/phase-6-playground.md` and, for its design and the words of its tours,
  `docs/phase-7-redesign.md`): `python/export_dashboard.py`
  writes its data into `dashboard/public/data/` (not in git; `--small` for tests, about 30
  seconds; the full export about 2 minutes on 4 cores) and `python/check_dashboard_data.py` checks it. In
  `dashboard/`: `npm run dev`, `build`, `typecheck`, `lint`, `test`, `e2e`. The file shapes are
  in `dashboard/data-format.md`. The export also copies the routing program in WebAssembly
  (`apps/routing_wasm`, built by `scripts/ci.sh` into `build/wasm/bin`; `--engine`) and its
  inputs into `data/engine/`, and the place list into `places.json`;
  `dashboard/scripts/check-engine.ts` is the engine check. `scripts/ci.sh dashboard-site`
  builds the published site;
  `.github/workflows/pages.yml` publishes it and starts only by hand. The repository's Pages
  source has to be "GitHub Actions": with "Deploy from a branch" every push to `main`
  replaces the dashboard with the README.
- `python/fetch_places.py` downloads the places a visitor can search by name (Natural Earth,
  one request, into `data/ground/places/`); by hand.
- `python/fetch_ground.py` downloads the ground data and
  `python/make_assumed_gateways.py` derives the assumed gateways; both by hand.
  `python/fetch_lens.py` downloads the LENS ping files (one request each, no
  retries; the files stay out of git, `data/lens/<date>/metadata.json` is kept).
- CI (`.github/workflows/ci.yml`) runs the same steps through the same
  `scripts/ci.sh`, so a green local check means a green CI. Prefer adding a
  step to `scripts/ci.sh` over putting logic in the workflow file, because
  logic that lives only in the workflow cannot be run locally.
- What each step catches and why: `docs/ci.md`.

## Architecture

| Directory | Module |
|---|---|
| `include/satsim/parallel/`, `src/parallel/` | A thread pool that shares out a loop; serial in the WebAssembly build |
| `include/satsim/core/`, `src/core/` | Angle conversions |
| `include/satsim/time/`, `src/time/` | `UtcTime` (two-part Julian date), GMST, UT1 and TT, the IERS Earth-orientation table |
| `include/satsim/frames/`, `src/frames/` | TEME to ITRF, TEME to J2000 (IAU-76/FK5), WGS-84 geodetic |
| `include/satsim/orbit/`, `src/orbit/` | OMM JSON loader, element-set choice, the SGP4 wrapper |
| `third_party/sgp4/` | Vallado's SGP4, vendored unmodified from python-sgp4 |
| `include/satsim/constellation/`, `src/constellation/` | Shells, planes, order in a plane, exclusion reasons, shell definitions from a file |
| `include/satsim/ground/`, `src/ground/` | Cities, gateways, PoPs, the home-PoP rule, great-circle distance, fibre delay |
| `include/satsim/topology/`, `src/topology/` | Positions per step, line of sight, elevation and masks, laser patterns, link state, ground links, physical checks |
| `include/satsim/failure/`, `src/failure/` | The failure schedule and its file, what is down at an instant, who can detect a failure from the laser plan |
| `include/satsim/network/`, `src/network/` | A weighted graph, Dijkstra (also avoiding given nodes), whether a path is up and its delay |
| `include/satsim/routing/`, `src/routing/` | The four routing strategies, the held route of one direction, how a route change is classified |
| `apps/propagate/` | The `propagate` program: snapshot and time range in, CSV out |
| `apps/constellation/` | The `constellation` program: each satellite's shell, plane and position, or why it has none |
| `apps/topology/` | The `topology` program: delay per city pair, direction and time step, under two endpoint models |
| `apps/routing/` | The `routing` program: each direction's route over time under several strategies, with the cause of every drop |
| `apps/failures/` | The `failures` program: what a failure schedule causes over time, the truth and each actor's view, every lane (baseline, reference, planner, local repair, flooding) stepped through it in continuous time, its measures, checks and CSVs |
| `apps/routing_wasm/` | The `routing` program as a WebAssembly module for the dashboard: a thin entry over the same library, built only with Emscripten |
| `apps/inputs/` | What `topology` and `routing` share: loading the snapshot and ground data, city pairs, positions and link states per step |
| `apps/common/` | Helpers every program shares: CSV, statistics, time steps, arguments |
| `tests/<module>/` | GoogleTest per module, with small fixtures |
| `tests/failures_app/` | The `failures` program's core on hand-made geometry, re-matching on ideal shells, the real geometry against `StepSource` |
| `dashboard/` | The web page: loaders that validate every file, the clock, the globe (three.js), charts (uPlot), the landing page (`src/home/`, `src/trip/`), the five tours (`src/tour/`, `src/tours/`) on one shared globe (`src/scene/`), the four data pages under `src/stories/`, the routing program's runner, worker and CSV converter under `src/engine/`, the engine check in `scripts/`, unit tests beside the code, browser tests in `e2e/` |
| `python/` | The dashboard's export and data check, snapshot and ground-data download, reference generation, validation (four independent models), SpaceX comparison, the Phase 2 runs, the Phase 3 reproductions, the Phase 4 failure files, runs and comparisons, plots |
| `data/starlink/<date>/` | One dated snapshot: element sets, IERS file, trajectory checksums |
| `data/ground/` | Cities and pairs; `places/`: the places a dashboard visitor can search; per date: SpaceX's PoP and location files, the community gateway list, assumed gateways; `hypatia/`: Hypatia's 100 cities |
| `data/lens/<date>/` | Checksums of the LENS dish ping files (the files are not in git) |
| `docs/` | Per phase: the spec (`phase-N-<name>.md`), the report (`phase-N-results.md`), its data and plots; `ci.md` |

`parallel` is the lowest module: it depends on nothing, and any module may use it.
Later modules may depend on earlier ones (core, time, frames, orbit,
constellation, ground, topology), never the reverse. `failure` may depend on
`topology` and the modules before it. `network` depends on nothing else, and
`routing` only on `network`.
A pool is passed as an argument by the program that made it; there is no global one.

## Conventions

- Prefer kilometres, seconds and radians inside the engine, with the unit in
  the name (`altitude_km`, `gmst_rad`), over degrees or metres, because a
  unit that is not in the name gets mixed silently. Degrees only at input and
  output.
- Prefer a frame in the type or function name (`teme_to_ecef`,
  `position_ecef_km`) over a bare vector, because positions in different
  frames look identical and mixing them gives plausible wrong numbers.
- Prefer a time scale in the type or parameter name (`utc`, `ut1`, `tt`)
  over a bare instant, for the same reason.
- Prefer returning a failed propagation as an error value that is counted
  over a position, because a decayed satellite must never look like a real
  one.
- Prefer `Eigen::Vector3d` for vectors over arrays or structs.

## Non-obvious domain rules

- Prefer feeding GP element sets only to SGP4 over any textbook orbit
  formula, because they are mean elements fitted to SGP4 and mean nothing
  outside it (errors of many kilometres).
- Prefer WGS-72 constants inside SGP4 and WGS-84 for latitude, longitude and
  height over one ellipsoid for both, because the element sets were fitted
  with WGS-72 and maps use WGS-84. Swapping either is a mistake (WGS-84 in
  SGP4 moves positions by 50 m to 6 km over three days).
- Prefer naming the frame at every step of TEME (SGP4 output, quasi-inertial)
  to PEF (rotated by GMST) to ITRF (plus polar motion) and TEME to J2000
  over treating them as interchangeable, because mixing them is silent: it
  produces positions that look right and are off by metres to thousands of
  kilometres.
- Prefer a time as whole days plus a fraction (or integer nanoseconds) over
  one `double` Julian date, because one double resolves only about 40 us,
  30 cm along the orbit. In Python, build Skyfield times with `ts.utc(...)`
  fields, never one float JD.
- Prefer UT1 for GMST and TT for precession and nutation over UTC for both,
  because GMST follows the Earth's actual rotation (ignoring UT1 - UTC costs
  about 36 m) and precession and nutation run on uniform time.
- Prefer keeping the catalogue number in this project's types over passing it
  into the vendored SGP4, because SGP4 copies it into a six-character buffer
  and numbers now go past five digits (python-sgp4 also refuses numbers
  above 339999; pass it a dummy).
- Prefer wrapping or configuring over editing anything in `third_party/`,
  because the vendored files are kept byte for byte as released (sha256 in
  `third_party/sgp4/README.md`) and the published test cases depend on them.
- Prefer one CelesTrak download per data update (about two hours), with no
  retries, over any retry loop, because CelesTrak blocks clients that repeat
  requests. Only `python/fetch_elements.py` downloads; never CI or tests.
- Prefer keeping a snapshot's SpaceX trajectory files over assuming they can
  be fetched again, because SpaceX replaces them several times a day and
  keeps no archive. They are not in git; `metadata.json` holds their sha256.
- Prefer finding shells and planes from positions propagated to one common time
  over the raw element values, because element sets have different epochs, plane
  orientations drift by degrees per day, and mean elements mean nothing outside
  SGP4.
- Prefer narrow height bands (a few km) for a shell over a wide one, because a
  satellite 1 km off slides about 1.2 degrees a day along the orbit against its
  shell, and several populations sit within 10 km of each other at 53 degrees.
- Prefer computing a laser link's longest length from the two heights over a
  fixed number, because the constellation was lowered in 2026 (about 4,500 km at
  today's heights, not the 5,000 km of the old 550 km shell).
- Prefer checking every gateway and PoP coordinate from the community dataset
  over trusting it, because it is US-only (45 gateways elsewhere are assumed at
  PoP sites) and its automatic place lookups put two PoPs in the wrong place.
- Prefer comparing with Hypatia through the independent Python model built with
  Hypatia's same-position grid over holding the program's +Grid to Hypatia's
  numbers, because on Hypatia's half-slot-staggered shell the nearest-distance
  +Grid is a different, shorter link set (about half the delay on Paris to
  Luanda). Hypatia's 15.19 revolutions per day is about 510 km, not 550.
- Prefer a non-sanitizer check executable for tests that read the full snapshot
  or the real ground files over a sanitizer test, because GCC's sanitizers make
  them take over a minute each. Keep new sanitizer tests on small shells for the
  same reason: one test on Hypatia's full shell took 11 minutes under GCC.
- Prefer taking longest-lived's candidate satellites per shell over one pair
  overall, because lasers never join two shells: candidates in different shells
  at the two ends gave New York to London a median of 270 ms over 71 hops.
- Prefer deciding whether a laser link is permanent from the widest angle the
  two satellites ever reach over the link's state at one instant, because a pair
  in sight at the reference time can be out of sight half an orbit later.
- Prefer building a plan from what the planner (or a satellite) knows over the true network,
  because after a failure the two differ until the news arrives, and that gap is what Phase 4
  measures. The truth decides only whether traffic gets through.
- Prefer one fixed list of laser links for a run (the planned ones, then every repair link the
  run will ever have, each with a status over time) over a list that grows while stepping,
  because link states, graphs and checks all index links by position.
- Prefer taking a satellite as down only from news that cannot have come from itself over "all
  its laser links are known down", because a working satellite whose neighbours all failed
  still carries traffic between two ground sites: that guess made every view wrong for good
  at a 30% failed share.
- Prefer adding any new input that decides positions or ground links to the keys in
  `apps/inputs/shared.cpp` over assuming the runs of a batch agree on it, because a wrong
  share gives plausible wrong numbers.
- Prefer a number in the dashboard's exported files over anything worked out in the page,
  because the data check can only vouch for what is in the files. The page interpolates
  positions, looks up the state at a time and formats; nothing else. The one exception is a
  route between two places the visitor picks: the routing program itself runs in the
  browser as WebAssembly, and the engine check vouches for it.
- Prefer holding the WebAssembly program to the native one on routes, drops and counts
  exactly and on delays within 1e-9 ms over byte-equal output, because its maths library is
  not glibc's and delays differ in the last digits (4.3e-14 ms measured). A different route
  is a real fault: never loosen that part.
- Prefer giving a WebAssembly build its header-only libraries from a directory of their own
  (`/opt/wasm-deps` in the image) over Ubuntu's package configurations, because those add
  `/usr/include` and the host's C headers then break the compile.
- Prefer grey level, line width, dashes and dot shape with a swatch beside the name over a hue
  in the dashboard, because the data pages are black, white and greys only, the landing page and
  the tours have one accent colour for what the words are about (`ACCENT` in
  `dashboard/src/theme.ts`), and a browser test fails on any other hue.
- Prefer changing a tour's words together with `docs/phase-7-redesign.md` section 3 over editing
  only the code, because the owner approves the words there, and prefer a sentence that holds for
  any run over one that fits today's numbers, because the numbers are filled in.
- Prefer interpolating positions along the arc after turning the later sample back by the
  Earth's rotation over a straight line between Earth-fixed samples, because at a 60 s sample
  step the arc is off by 12 m at most and the straight line by kilometres.
- Prefer exact IEEE arithmetic over `-ffast-math`, because it breaks the
  bit-level agreement with the published SGP4 cases and differs between
  arm64 (local) and x86-64 (CI).

## Working model: Fable orchestrates, Opus implements

A strategy being tried on this project. Revisit it if it isn't paying off.

- **Claude Fable 5.2 (the main session) is the orchestrator and architect.**
  It owns design, task breakdown, the briefs given to subagents, review of
  what they return, and verification.
- **Implementation goes to Opus 5.5 subagents** (`model: "opus"` on the Agent
  tool). Give each one a narrow, self-contained brief: the goal, the files it
  may touch, the constraints, and what done looks like (tests, check command).
- **Be selective with subagents, because they burn usage limits.** Spawn one
  only when there is a real, well-scoped implementation unit. Prefer one agent
  per coherent unit of work over wide fan-outs, and parallelize only pieces
  that are truly independent. Trivial edits, small fixes and anything that is
  a handful of tool calls are done directly by Fable rather than delegated.
- **Fable owns this codebase.** Delegating the typing does not delegate the
  responsibility: Fable is accountable for the code being correct, working and
  hygienic. Never accept a subagent's report at face value. Read the diff, run
  the check command, and fix or send back anything that is wrong, sloppy,
  untested or out of scope before it is committed.

## Working rules

The rules from the owner's global file that this project relies on.

- **Plan, implement, verify, commit.** For anything non-trivial write a short
  plan first, then verify by running `scripts/check.sh` for real. Never assume it
  passes. Cross-cutting plans are kept in `docs/`.
- **A bug becomes a failing test first.** Reproduce it as a test named after the
  bug, confirm it fails for the right reason, fix the code without editing that
  test, then run the full check.
- **Prove new tests can fail.** After a unit of work, plant bugs one at a time
  (never committed), run `scripts/check.sh asan-clang`, and confirm a named test
  fails on each.
- **Self-review before every commit:** only the intended files changed; every
  plan item is present; the check ran and is green; edge cases and data-critical
  arithmetic traced by hand on one example; line numbers, signatures and helpers
  re-read rather than remembered.
- **One commit per finished feature,** with a clear subject and the
  `Co-Authored-By` trailer of the model in use.
- **Decisions belong to the owner and are put to him in chat,** with the options
  and a recommendation. No open questions or option lists in specs or other
  committed files. `DECISIONS.md` holds only decisions he has made, in his words:
  edit it only when he asks, and commit it only when he says.
- **Stop and tell the owner** when a result contradicts one of his decisions or a
  tolerance in a spec. Never tune a result to match a published number.
- **Explain in simple words,** define each term at first use, and report what
  failed or was skipped as plainly as what passed.
- **Never run `/code-review ultra`** (it is billed separately); `high` is the
  default and the ceiling.
- **Confirm before destructive git operations:** history rewrites, hard resets,
  `git clean`, forced anything.

## Pushing, and working in a cloud session

- **On the owner's computer:** local commits only. Never push or open a pull
  request without his explicit OK, each time.
- **In a cloud session,** work that is not pushed is lost when the session ends.
  Work on a branch of its own and push that branch as often as needed. Never
  push to `main`, never merge into it and never open a pull request without the
  owner's explicit OK, each time.
- **Docker in the cloud:** it is installed but the daemon does not start by
  itself; run `dockerd` in the background (or have the environment's setup script
  do it) before `scripts/check.sh`. The image is rebuilt in every new session.
  After the session's worker restarts, `dockerd` can fail with "timeout waiting for
  containerd": stop any `containerd`, delete `/var/run/docker/containerd/containerd.pid` and
  `/var/run/docker.pid`, and start it again.
  If the image build fails at `pip install` with a certificate error (the cloud's proxy
  re-signs HTTPS), build it from a copy of the Dockerfile outside the repo that also copies
  `/root/.ccr/ca-bundle.crt` in and sets `PIP_CERT` to it, tag it `satsim-ci`, and run
  `scripts/ci.sh <step>` in it with the `docker run` line of `scripts/check.sh`. Never
  commit that copy. The same copy needs two more changes for the dashboard: `CURL_CA_BUNDLE`
  and `NODE_EXTRA_CA_CERTS` set to that bundle, and, because the cloud cannot reach
  Playwright's download host, the session's own browsers copied in from `/opt/pw-browsers`
  with `playwright install-deps chromium` in place of `install --with-deps`. If Docker Hub
  answers 429, start the copy `FROM` an image already built in the session. For Emscripten,
  the session of 2026-11-27 downloaded the release named in the Dockerfile on the host
  (storage.googleapis.com is reachable there), copied it in with `COPY` and dropped the
  `curl` line, keeping the sha256 check; the download inside `docker build` was not tried.
- **Not in git, so not in the cloud:** a snapshot's SpaceX trajectory files
  (only `python/compare_spacex.py` needs them, and they cannot be downloaded
  again), the LENS ping files (`python/fetch_lens.py`; only
  `python/compare_lens.py` needs them), and everything under `results/` (the
  runners regenerate it). The committed summaries in `docs/phase-N-data/` hold
  the numbers the reports quote.

## Repo

- Public GitHub repo; GitHub is the source of truth.
- Never commit secrets: everything here is publicly visible.
