# Phase 7 results: a faster page, a clearer page, faster runs

What was done for [the Phase 7 plan](phase-7-plan.md) and [the redesign](phase-7-redesign.md),
how it was checked and what it gained. Every number was measured on 2026-12-27 in a cloud
session (x86-64, 4 cores at 2.1 GHz, Chromium without a graphics card), on the snapshot of
2026-11-18.

## Targets

| What | Before | Target | Now |
|---|---|---|---|
| Landing page usable, 4G (9 Mb/s) | 14.3 s | 3 s or less | **2.2 s** |
| Landing page download | 14.3 MB | 2.5 MB or less | **1.48 MB** |
| A new pair of places chosen to its first route, first time | about 13 s | 3 s or less | **2.5 s** (the whole run: 11.8 s) |
| Drawing while paused and untouched | every frame | none | **none**, on all ten pages |
| Two-hour route run, 4 cores | 210 s | 100 s or less | **83 s** (one core: 154 s) |
| "A whole region fails" run, one core | 19.7 s | 13 s or less | **12.6 s** |
| Phase 4's full set of runs, 4 cores | about 2.7 h | half or less | **1.25 h** (1 h 26 min from start to finish) |
| CI on a push, caches warm | 9.6 min | 6 min or less | **6.1 to 6.5 min** over three runs, a narrow miss |

"Before" is `main` at `7d15c40`. The region run's was measured again next to the new one (the
plan had 18.6 s). CI's time is that of three runs of the pull request on 2026-12-30: 6 min 17 s,
6 min 5 s and 6 min 29 s. The longest job is the first quarter of the browser tests, and most of
that is the colour test, which waits at every step of every tour until the camera stands still.
With less motion it would be quicker, but then the moving dots would go unchecked.

The full export of the dashboard's data takes 129 s, against 357 s.

## The page

**One path, and why it goes that way.** The landing page is a globe and one sentence, "A message
from New York to London takes 21 ms through 5 satellites", which is the answer and the form at
once. Under it, a bar shows how long each part of the path takes.

![The landing page](img/phase-7/landing.png)

Everything else is in five short tours, one idea a step. The first follows a message up to a
satellite, across by laser, down to a ground station and into a cable, and gives the reason for
each part, for any two places the visitor picks.

![Why a cable from there? A step of the first tour](img/phase-7/why-cable.png)

![A satellite breaks, and the spare path takes over](img/phase-7/broken.png)

![The landing page and two tours on a phone](img/phase-7/phone.png)

Dotted words explain themselves at a tap. Tables, settings and what was assumed are behind "Show
me the data". The four pages of Phase 5 are still there, behind that, and nothing measured was
removed.

**New numbers from the engine.** The page needed the length and time of each part of a path.
`routing --legs-out` writes them, and the run fails if they do not add up to the route's delay.
An independent Python model works them out again and agrees within 6.9e-13 ms. The program in the
browser can now run the realistic model too, and the engine check holds it to the native one.

**What made it fast.** Satellite positions come in ten-minute files, a route's direction is a
file of its own, the globe is drawn only when something changed, and a run's first rows are shown
while the engine works out the rest.

## The engine

It stays in C++. Rust and C were timed on the two heaviest calculations: better C++ beat both on
the path search, and Rust's gain of about 15% on satellite positions came with last digits that
differ from the published SGP4 cases.

| Change | What it does |
|---|---|
| The Earth's rotation once per time step | It was worked out again for every satellite |
| A faster path search | Compares two whole numbers in place of three values, and stops at the target when one path is wanted |
| Two satellites for one link | A question about one laser link no longer works out all 8,395 |
| `--threads N` | Positions, ground links and the per-city searches share the cores |
| `failures --batch` | Phase 4's runs share what they have in common |

**The results did not change.** Thirteen fixed runs (both models, all four strategies, both
planners, failures of each kind) give files byte-identical to `7d15c40`'s, with one thread and
with four.

**Phase 4 again, whole.** All 3,326 runs were made again, and every one passed its cross-check.
The 2.7 h of before is the time of every run added up (10.9 h) and shared among 4 cores. The same
sum is now 5.0 h, so 1.25 h, or 46%. From start to finish, with the baselines and the summaries,
it took 1 h 26 min; that was not timed before.

Compared with `docs/phase-4-data/` as it was, every value is the same but the run times and
95 rows of `measures.csv` (of 6,198). All 95 are a customer's path under `flooding` after a whole
region fails. In 92 of them the time without a route differs by less than a billionth of a
second, and in three by 0.01 s. Phase 7 did not cause it: `7d15c40` gives the new values in all
95. The earlier rows come from the program as it was before `9997291`, a fix to when a dish
starts its detection clock: built from the commit before that fix, it gives the earlier values
in all 95. The fix was made just before the results were committed, and these rows were not made
again after it. No number quoted in the Phase 4 report changes, and its 15 plots drawn from either
set are the same picture. `measures.csv` now holds the new rows.

## Checks

`scripts/check.sh`, every step green on the final tree: 871 tests under AddressSanitizer with GCC
and with Clang, 38 under ThreadSanitizer (a new step), 891 under Valgrind, clang-tidy, the four
validators, the data check, the engine check, 251 unit tests of the page and 73 browser tests.

**Planted bugs.** Every unit's tests were tried against bugs put in on purpose and never
committed. Of the page's twelve for the browser tests, ten were caught at first. One got past
because the colour test looked only at the first step of a tour; it now looks at every step. The
other changed nothing the page does, and a better version of it was caught.

**Found by looking, not by tests.** Trying places the tests do not use showed close-up views
upside down south of the equator, a page that jumped when a message had no path, and a place box
that added a new name to the old one. Each has a test now.

**Found by CI, whose machines draw faster.** A quick drag of the globe that ended where it began
counted as a click, and a second choice made while the engine was still downloading left an error
nobody caught. Each has a test now that does not depend on the machine's speed.

## Limits

- **A customer's path can take a long way round.** The model's dish follows the highest satellite
  in its sky, and lasers join only satellites of the same shell. From Reykjavik the path comes
  down in London, Madrid, Stockholm, Dakar or Fortaleza within the same ten minutes. The tour
  shows the first second of that run, and its data drawer says why.
- **Cables and ground stations outside the United States are assumed.** No public list has them.
  A cable's time is that of light over the shortest line on the ground times 1.98.
- **119 of the 7,342 listed places have no exit point,** because SpaceX's public list of customer
  addresses has none in their country. The page says so in place of a customer's path.
- **The page has not been tried by someone new to the project.**

## Reproducing every number

```sh
scripts/check.sh                      # every check
scripts/ci.sh dashboard-site          # inside the image: the full export, its check, the built page
cd dashboard && node scripts/measure-page.ts
python3 python/run_phase4.py --failures build/validate/bin/failures --jobs 4 \
    --out results/phase-4 --data-dir build/phase-4-data
```
