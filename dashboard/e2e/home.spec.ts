// The browser test of the landing page: it opens with the saved run playing; places chosen by
// keyboard are worked out in the page by the WebAssembly engine, and what the page shows (the
// sentence, the parts of the trip, each rule's route or break in the data drawer) equals the
// CSV files the engine returned; a click on the globe offers the place where the camera looks; a
// shared link reproduces a run; impossible pairs and places without coverage are said plainly;
// the page keeps animating while the engine works.
//
// The engine's own output is read through window.__satsimExplore and the section's data-run
// (a digest of the routes CSV), which the page keeps for this test (trip/journey.ts).

import { expect, test, type Page } from '@playwright/test';
import { open, parseCsv, readData, seekReadouts, utcPlus, watchErrors } from './helpers';

interface EngineBlock {
  strategies: string[];
  window: { start_utc: string; duration_s: number };
}
const engine = (readData('manifest.json') as { engine: EngineBlock }).engine;
const DURATION = Math.min(600, engine.window.duration_s);
const sites = (readData('sites.json') as { sites: { name: string; lat_deg: number; lon_deg: number }[] }).sites;
const story = readData('story-try.json') as { directions: { from: number; to: number }[] };
const RUN_TIMEOUT = 120_000;

interface LastRun {
  routesCsv: string;
  legsCsv: string;
  exitCode: number;
  names: { from: string; to: string };
  request: { start_utc: string; duration_s: number; from: { name: string }; to: { name: string } };
}

/** The same digest as the page's (FNV-1a, 32 bits). */
function digest(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The page with the route planner that looks only at the moment of each re-plan (`start`),
 * for the saved run (the route story's first pair, as the engine worked it out) and for runs
 * made in the page. With the page's own planner no place tried has a moment without a
 * connection in these minutes; with this one there are some, so the page can be seen saying so. */
async function withGaps(page: Page): Promise<void> {
  const index = readData('story-route.json') as { settings: { duration_s: number }; directions: { file: string }[] };
  const directions = index.directions.slice(0, 2).map((d) => {
    const { strategies, ...ends } = readData(d.file) as { strategies: Record<string, unknown> };
    return { ...ends, strategies: Object.fromEntries(engine.strategies.map((s) => [s, strategies[s]])) };
  });
  const saved = Buffer.from(JSON.stringify({ ...index, settings: { ...index.settings, strategies: engine.strategies }, directions }));
  const changed = readData('manifest.json') as {
    files: { path: string; bytes: number }[];
    engine: { arguments: string[]; settings: { planner: string } };
  };
  changed.engine.settings.planner = 'start';
  changed.engine.arguments[changed.engine.arguments.indexOf('--planner') + 1] = 'start';
  for (const f of changed.files) if (f.path === 'story-try.json') f.bytes = saved.length;
  await page.route('**/data/manifest.json', (r) => r.fulfill({ json: changed }));
  await page.route('**/data/story-try.json', (r) => r.fulfill({ contentType: 'application/json', body: saved }));
}

async function lastRun(page: Page): Promise<LastRun> {
  const last = await page.evaluate(() => (window as unknown as { __satsimExplore?: { last: unknown } }).__satsimExplore?.last ?? null);
  expect(last, 'the page kept the last run for the test').not.toBeNull();
  return last as LastRun;
}

/** Type a name into a box and take the first suggestion with the keyboard. */
async function choose(page: Page, box: number, text: string): Promise<void> {
  const input = page.locator('.place-box').nth(box).locator('input');
  await input.click();
  await input.pressSequentially(text, { delay: 20 });
  await expect(page.locator('.place-box').nth(box).locator('[role="option"]').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /option-0$/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.place-box').nth(box)).toHaveAttribute('data-chosen', 'true');
}

async function waitForRun(page: Page, to: string | null = null): Promise<void> {
  if (to !== null) await expect(page.locator('.home')).toHaveAttribute('data-to', to, { timeout: RUN_TIMEOUT });
  await expect(page.locator('.home')).toHaveAttribute('data-run-state', 'done', { timeout: RUN_TIMEOUT });
}

/** Lagos to London: the shortest way to start a run (London is there already). */
async function chooseLagos(page: Page): Promise<void> {
  await choose(page, 0, 'lagos');
}

/** Stop the clock, on any machine. The button is redrawn a frame after the clock starts, so one
 * look at it can say "paused" while the clock runs (seen at 3 frames a second): click if it
 * says playing, then require that it says paused and that the time stands still. */
async function pause(page: Page): Promise<void> {
  const button = page.locator('.home-pause');
  const home = page.locator('.home');
  await expect(async () => {
    if ((await button.textContent()) === 'Pause') await button.click();
    const t = await home.getAttribute('data-t');
    await page.waitForTimeout(700);
    expect(await button.textContent()).toBe('Play');
    expect(await home.getAttribute('data-t')).toBe(t);
  }).toPass({ timeout: 30_000 });
}

/** The numbers behind the route on screen: the drawer beside the globe. */
async function openData(page: Page): Promise<void> {
  await page.locator('.home-data').click();
  await expect(page.locator('dialog.drawer .readouts li')).toHaveCount(engine.strategies.length);
}

/** Each rule's readout at clock time t equals the engine's routes CSV at that second, and the
 * sentence and the trip bar show the fastest rule's numbers. */
async function expectShowsRun(page: Page, run: LastRun, t: number): Promise<string[]> {
  const rows = parseCsv(run.routesCsv);
  await seekReadouts(page, t);
  const utc = utcPlus(run.request.start_utc, Math.floor(t));
  const seen: string[] = [];
  for (const s of engine.strategies) {
    const row = rows.find((r) => r.from === run.names.from && r.to === run.names.to && r.strategy === s && r.utc === utc);
    expect(row, `the routes CSV has ${s} at ${utc}`).toBeDefined();
    const li = page.locator(`.readouts li[data-strategy="${s}"]`);
    if (row?.status === 'ok') {
      await expect(li).toHaveAttribute('data-state', 'route');
      await expect(li).toHaveAttribute('data-route', row.route ?? '');
      expect(Number(await li.getAttribute('data-delay-ms'))).toBe(Number(row.one_way_ms));
    } else {
      await expect(li).toHaveAttribute('data-state', 'drop');
      await expect(li).toHaveAttribute('data-cause', row?.drop_cause ?? '');
    }
    seen.push(`${s}:${row?.status ?? ''}`);
  }
  // The sentence and the trip bar: the fastest rule's delay and satellites, and its parts.
  const row = rows.find((r) => r.from === run.names.from && r.to === run.names.to && r.strategy === 'lowest-delay' && r.utc === utc);
  const answer = page.locator('.answer');
  if (row?.status === 'ok') {
    const hops = (row.route ?? '').split(' ').length;
    await expect(answer).toHaveAttribute('data-state', 'route');
    await expect(answer).toHaveAttribute('data-delay-ms', String(Number(row.one_way_ms)));
    await expect(answer).toHaveAttribute('data-satellites', String(hops));
    await expect(answer).toHaveText(`takes ${Math.round(Number(row.one_way_ms))} ms through ${hops} satellite${hops === 1 ? '' : 's'}.`);
    const legs = parseCsv(run.legsCsv).find((r) => r.from === run.names.from && r.to === run.names.to && r.strategy === 'lowest-delay' && r.utc === utc);
    const parts = [legs?.up_ms, ...(hops > 1 ? [legs?.lasers_ms] : []), legs?.down_ms].map(Number);
    expect(await page.locator('.trip-bar li b').allTextContents()).toEqual(parts.map((ms) => `${ms.toFixed(1)} ms`));
    expect(Math.abs(parts.reduce((sum, ms) => sum + ms, 0) - Number(row.one_way_ms)), 'the parts add up to the whole').toBeLessThan(1e-6);
  } else {
    await expect(answer).toHaveAttribute('data-state', 'drop');
    await expect(answer).toHaveAttribute('data-cause', row?.drop_cause ?? '');
  }
  return seen;
}

test('the page opens with a route from the saved run, playing, all of it on the first screen', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  const home = page.locator('.home');
  await expect(home).toHaveAttribute('data-run-state', 'saved');
  const first = story.directions[0];
  await expect(home).toHaveAttribute('data-from', sites[first?.from ?? 0]?.name ?? '');
  await expect(page.locator('.place-box').nth(0).locator('input')).toHaveValue(sites[first?.from ?? 0]?.name ?? '');
  await expect(page.locator('.place-box').nth(1).locator('input')).toHaveValue(sites[first?.to ?? 0]?.name ?? '');
  await expect(page.locator('.answer')).toHaveText(/^takes \d+ ms through \d+ satellites?\.$/);
  // Playing: the clock moves without a press.
  const t0 = Number(await home.getAttribute('data-t'));
  await expect.poll(async () => Number(await home.getAttribute('data-t'))).toBeGreaterThan(t0);
  expect(errors).toEqual([]);
});

test('two cities typed by keyboard give a route worked out in the page, shown as the engine wrote it', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, 'explore');
  // The first choice starts a run already; the second one takes its place.
  await choose(page, 0, 'lagos');
  await expect(page.locator('.home')).toHaveAttribute('data-run-state', /running|partial|done/);
  await choose(page, 1, 'sydney');
  await expect(page.locator('.place-box').nth(1).locator('input')).toHaveValue('Sydney');
  await waitForRun(page, 'Sydney');

  const run = await lastRun(page);
  expect(run.exitCode).toBe(0);
  expect(run.request.start_utc).toBe(engine.window.start_utc);
  expect(run.request.duration_s).toBe(DURATION);
  expect(run.request.from.name).toBe('Lagos');
  expect(run.request.to.name).toBe('Sydney');
  await expect(page.locator('.home')).toHaveAttribute('data-run', digest(run.routesCsv));
  await expect(page.locator('.home')).toHaveAttribute('data-from', 'Lagos');
  // Every rule has a row per second of the run, both ways.
  expect(parseCsv(run.routesCsv).length).toBe((DURATION + 1) * 2 * engine.strategies.length);

  await pause(page);
  await openData(page);
  await expect(page.locator('.run-note')).toContainText('Worked out just now in your browser');
  const rows = parseCsv(run.routesCsv);
  const drop = rows.find((r) => r.from === run.names.from && r.to === run.names.to && r.status !== 'ok');
  const dropAt = drop === undefined ? null : (Date.parse(`${drop.utc ?? ''}Z`) - Date.parse(`${run.request.start_utc}Z`)) / 1000;
  // A second where the fastest rule's route or state differs from every other rule's, so a
  // sentence that followed another rule would show other numbers.
  const at = (strategy: string, utc: string): string => {
    const r = rows.find((x) => x.from === run.names.from && x.to === run.names.to && x.strategy === strategy && x.utc === utc);
    return `${r?.status ?? ''} ${r?.route ?? ''} ${r?.one_way_ms ?? ''}`;
  };
  let differs: number | null = null;
  for (let k = 0; k <= DURATION && differs === null; k++) {
    const utc = utcPlus(run.request.start_utc, k);
    if (engine.strategies.every((s) => s === 'lowest-delay' || at(s, utc) !== at('lowest-delay', utc))) differs = k;
  }
  expect(differs, 'a second where the rules disagree').not.toBeNull();
  const times = [0, 37.5, DURATION / 2, DURATION, differs ?? 0, ...(dropAt === null ? [] : [dropAt, dropAt + 0.5])];
  for (const t of times) await expectShowsRun(page, run, t);

  // The other direction is the engine's other direction.
  await page.locator('.segmented[aria-label="Direction"] button').nth(1).click();
  await expect(page.locator('.home')).toHaveAttribute('data-from', 'Sydney');
  await expectShowsRun(page, { ...run, names: { from: run.names.to, to: run.names.from } }, 60);
  expect(errors).toEqual([]);
});

test('a name being typed is not overwritten when a run ends, and a half-typed one goes back', async ({ page }) => {
  await open(page, 'explore');
  await chooseLagos(page);
  const to = page.locator('.place-box').nth(1).locator('input');
  const before = await to.inputValue();
  await to.fill('syd');
  await waitForRun(page);
  await expect(to).toHaveValue('syd');
  await page.locator('.home-pause').focus();
  await expect(to).toHaveValue(before);
});

test('a box that was just used takes a new name in place of the old one', async ({ page }) => {
  // The fault: Enter left the cursor in the box, so the next click selected nothing and the
  // new name was added to the old one ("LagosSydney").
  await open(page, 'explore');
  await choose(page, 1, 'Lagos');
  const input = page.locator('.place-box').nth(1).locator('input');
  await input.click();
  await input.pressSequentially('Syd', { delay: 20 });
  await expect(input).toHaveValue('Syd');
});

test('a quick drag that ends where it began turns the globe and offers no place', async ({ page }) => {
  // The fault: only the press and the release were compared, so on a fast machine a drag there
  // and back counted as a click. The events are sent in one go, so no machine is too slow for it.
  await open(page, 'explore');
  await pause(page);
  const gesture = (away: number): Promise<void> =>
    page.locator('.globe-box').evaluate((box, dx) => {
      const r = box.getBoundingClientRect();
      const send = (type: string, x: number): void => {
        box.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, clientX: x, clientY: r.top + r.height / 2 }));
      };
      const middle = r.left + r.width / 2;
      send('pointerdown', middle);
      send('pointermove', middle + dx);
      send('pointermove', middle);
      send('pointerup', middle);
    }, away);
  await gesture(90);
  await expect(page.locator('.picker')).toBeHidden();
  // A hand that shakes by a few pixels still clicks.
  await gesture(3);
  await expect(page.locator('.picker')).toBeVisible();
});

test('a click on the globe offers the place under it, as the start or the end', async ({ page }) => {
  await open(page, 'explore');
  await pause(page);
  // The camera looks at the globe from above the middle of the saved run's two places, so the
  // middle of the globe's area is that point.
  const first = story.directions[0];
  const a = sites[first?.from ?? 0];
  const b = sites[first?.to ?? 0];
  const ecef = (p: { lat_deg: number; lon_deg: number } | undefined): number[] => {
    const lat = ((p?.lat_deg ?? 0) * Math.PI) / 180;
    const lon = ((p?.lon_deg ?? 0) * Math.PI) / 180;
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  };
  const [x, y, z] = ecef(a).map((v, k) => v + (ecef(b)[k] ?? 0)) as [number, number, number];
  const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
  const lon = (Math.atan2(y, x) * 180) / Math.PI;

  const globe = await page.locator('.globe-box').boundingBox();
  if (globe === null) throw new Error('no globe');
  const picker = page.locator('.picker');
  // A drag turns the globe and offers nothing.
  await page.mouse.move(globe.x + globe.width / 2, globe.y + globe.height / 2);
  await page.mouse.down();
  await page.mouse.move(globe.x + globe.width / 2 + 90, globe.y + globe.height / 2 + 10, { steps: 6 });
  await page.mouse.move(globe.x + globe.width / 2, globe.y + globe.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(picker).toBeHidden();

  await open(page, 'why');
  await open(page, 'explore');
  await expect(page.locator('.globe-box')).toHaveAttribute('data-look', 'still');
  await page.mouse.click(globe.x + globe.width / 2, globe.y + globe.height / 2);
  await expect(picker).toBeVisible();
  const value = (await picker.locator('b').textContent()) ?? '';
  const m = /^Point at ([\d.]+)° ?([NS]?), ([\d.]+)° ?([EW]?)$/.exec(value);
  expect(m, `"${value}" names a point (the middle of the two places is far from any town)`).not.toBeNull();
  const shownLat = Number(m?.[1]) * (m?.[2] === 'S' ? -1 : 1);
  const shownLon = Number(m?.[3]) * (m?.[4] === 'W' ? -1 : 1);
  expect(Math.abs(shownLat - lat), `latitude ${shownLat} for ${lat}`).toBeLessThanOrEqual(0.3);
  expect(Math.abs(shownLon - lon), `longitude ${shownLon} for ${lon}`).toBeLessThanOrEqual(0.3);
  await picker.getByRole('button', { name: 'To here' }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator('.place-box').nth(1).locator('input')).toHaveValue(value);
  await expect(page.locator('.home')).toHaveAttribute('data-run-state', /running|partial|done/);
});

test('the address keeps the choice, and opening it reproduces the run', async ({ page, context }) => {
  await open(page, 'explore');
  await choose(page, 0, 'reykjav');
  await choose(page, 1, 'tokyo');
  await waitForRun(page, 'Tokyo');
  const hash = await page.evaluate(() => location.hash);
  expect(hash).toMatch(/^#explore\?from=Reykjav%C3%ADk,64\.\d+,-21\.\d+&to=Tokyo,35\.\d+,139\.\d+/);
  const run = await lastRun(page);

  const other = await context.newPage();
  await other.goto(`./${hash}`);
  await expect(other.locator('body')).toHaveAttribute('data-ready', 'true');
  await waitForRun(other, 'Tokyo');
  await expect(other.locator('.place-box').nth(0).locator('input')).toHaveValue('Reykjavík');
  await expect(other.locator('.home')).toHaveAttribute('data-run', digest(run.routesCsv));
  expect((await lastRun(other)).routesCsv).toBe(run.routesCsv);
});

test('the same place twice is refused in plain words, and nothing runs', async ({ page }) => {
  await open(page, 'explore');
  await choose(page, 0, 'london');
  await expect(page.locator('.home')).toHaveAttribute('data-run-state', 'refused');
  await expect(page.locator('.notice')).toContainText('From and To are the same place (London). Choose two different places.');
  expect(await page.evaluate(() => (window as unknown as { __satsimExplore?: { last: unknown } }).__satsimExplore?.last ?? null)).toBeNull();
  await expect(page.locator('.home')).not.toHaveAttribute('data-run', /./);
});

test('a place at the pole, where satellites are sometimes out of view, says so with the engine’s cause', async ({ page }) => {
  // No point of this snapshot is out of view for the whole run (the polar shell passes over
  // both poles), so this checks the gaps; a run with no connection at all is a unit test.
  await withGaps(page);
  await page.goto('./#explore?from=North%20Pole,90,0&to=London,51.5072,-0.1275');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await waitForRun(page, 'London');
  const run = await lastRun(page);
  const drop = parseCsv(run.routesCsv).find((r) => r.from === run.names.from && r.strategy === 'lowest-delay' && r.status !== 'ok');
  expect(drop, 'the fastest rule has a moment without a connection').toBeDefined();
  await pause(page);
  await openData(page);
  const t = (Date.parse(`${drop?.utc ?? ''}Z`) - Date.parse(`${run.request.start_utc}Z`)) / 1000;
  await seekReadouts(page, t);
  const answer = page.locator('.answer');
  await expect(answer).toHaveAttribute('data-state', 'drop');
  await expect(answer).toHaveAttribute('data-cause', drop?.drop_cause ?? '');
  await expect(answer).toHaveText('can’t get through at this moment.');
  await expect(page.locator('.trip-why')).toHaveText(/^Because .+\.$/);
});

test('the exact delay follows the clock even when its rounded text stays the same', async ({ page }) => {
  // The fault: the sentence was redrawn only when its text changed, and the text is rounded,
  // so its exact value (data-delay-ms) could stay that of an earlier second.
  await page.goto('./#explore?from=Lagos,6.4433,3.3915&to=Sydney,-33.92,151.1852');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await waitForRun(page, 'Sydney');
  const run = await lastRun(page);
  await pause(page);
  await openData(page);
  const rows = parseCsv(run.routesCsv).filter(
    (r) => r.from === run.names.from && r.to === run.names.to && r.strategy === 'lowest-delay',
  );
  const k = rows.findIndex((r, i) => {
    const next = rows[i + 1];
    return (
      next !== undefined &&
      r.status === 'ok' &&
      next.status === 'ok' &&
      r.route === next.route &&
      r.one_way_ms !== next.one_way_ms &&
      Math.round(Number(r.one_way_ms)) === Math.round(Number(next.one_way_ms))
    );
  });
  expect(k, 'two seconds with one rounded delay').toBeGreaterThanOrEqual(0);
  for (const step of [k, k + 1]) {
    await seekReadouts(page, step);
    await expect(page.locator('.answer')).toHaveAttribute('data-delay-ms', String(Number(rows[step]?.one_way_ms)), { timeout: 10_000 });
  }
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`nothing moves while the clock runs, at ${width} wide`, async ({ page }) => {
    // The fault: a text is one line long at one second and two or three at the next (a route,
    // then no connection), and every change moved the whole page, many times a second.
    await page.setViewportSize({ width, height });
    await withGaps(page);
    await open(page, 'explore');
    await pause(page);
    await openData(page);
    const places = (): Promise<Record<string, string>> =>
      page.evaluate(() => {
        const at = (selector: string): string => {
          const r = document.querySelector(selector)?.getBoundingClientRect();
          return r === undefined ? 'missing' : `${Math.round(r.top)} ${Math.round(r.height)}`;
        };
        return { globe: at('.globe-box'), sentence: at('.sentence'), trip: at('.trip-bar'), why: at('.trip-why'), buttons: at('.home .buttons'), readouts: at('.readouts') };
      });
    const seen = new Map<string, Set<string>>();
    const states = new Set<string>();
    for (let t = 0; t <= DURATION; t += 5) {
      await seekReadouts(page, t);
      states.add((await page.locator('.answer').getAttribute('data-state')) ?? '');
      for (const [name, value] of Object.entries(await places())) {
        if (!seen.has(name)) seen.set(name, new Set());
        seen.get(name)?.add(value);
      }
    }
    expect([...states].sort(), 'the run shows both a route and a moment without a connection').toEqual(['drop', 'route']);
    for (const [name, values] of seen) expect([...values], `places of ${name}`).toHaveLength(1);
  });
}

test('the page keeps animating while the engine works', async ({ page }) => {
  await open(page, 'explore');
  await chooseLagos(page);
  const home = page.locator('.home');
  await expect(page.locator('.notice')).toContainText(/Loading the simulator|Working out the route/);
  await expect(page.locator('.notice-cancel')).toBeVisible();
  await expect(page.locator('.notice')).toContainText('Working out the route', { timeout: RUN_TIMEOUT });
  // Frames and the saved run's clock both advance during the run.
  const sample = await page.evaluate(
    () =>
      new Promise<{ frames: number; t0: number; t1: number }>((resolve) => {
        const clock = document.querySelector('.home') as HTMLElement;
        const t0 = Number(clock.dataset.t);
        let frames = 0;
        const start = performance.now();
        const step = (now: number): void => {
          frames++;
          if (now - start < 1000) requestAnimationFrame(step);
          else resolve({ frames, t0, t1: Number(clock.dataset.t) });
        };
        requestAnimationFrame(step);
      }),
  );
  expect(await home.getAttribute('data-run-state'), 'the engine was still working').toMatch(/^(running|partial)$/);
  // Not frozen: with the engine on the page's own thread no frame is drawn until the run ends.
  // The limit is low because software WebGL on a small machine draws about 3 frames a second
  // (measured on GitHub's runner; about 30 on a 4-core cloud machine).
  expect(sample.frames, 'frames in one second during the run').toBeGreaterThanOrEqual(2);
  // The clock moves; it starts again at 0 when the first part of the new run comes.
  expect(sample.t1).not.toBe(sample.t0);
  await waitForRun(page);
  await expect(page.locator('.notice')).toBeHidden();
  await expect(page.locator('.home-why')).toBeVisible();
});

test('the first part of a run plays while the rest is worked out, with the numbers of the whole', async ({ page }) => {
  await open(page, 'explore');
  await openData(page);
  await page.locator('.drawer-close').click();
  await chooseLagos(page);
  const home = page.locator('.home');
  await expect(home).toHaveAttribute('data-run-state', 'partial', { timeout: RUN_TIMEOUT });
  await expect(home).toHaveAttribute('data-from', 'Lagos');
  const early = await page.evaluate(
    () =>
      new Promise<{ t: number; state: string; route: string; delay: string; bar: string }>((resolve) =>
        // Two frames later the sentence shows the clock's time.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const at = (s: string): HTMLElement => document.querySelector(s) as HTMLElement;
            const { t, runState } = at('.home').dataset;
            const { delayMs, satellites } = at('.answer').dataset;
            resolve({ t: Number(t), state: runState ?? '', route: satellites ?? '', delay: delayMs ?? '', bar: at('.trip-bar').className });
          }),
        ),
      ),
  );
  expect(early.state, 'the engine was still working').toBe('partial');
  expect(early.t).toBeLessThan(DURATION);
  expect(early.bar, 'the parts of the trip are known too').not.toContain('unknown');

  await waitForRun(page);
  const run = await lastRun(page);
  const utc = utcPlus(run.request.start_utc, Math.floor(early.t));
  const row = parseCsv(run.routesCsv).find((r) => r.from === run.names.from && r.strategy === 'lowest-delay' && r.utc === utc);
  expect({ route: early.route, delay: Number(early.delay) }).toEqual({ route: String((row?.route ?? '').split(' ').length), delay: Number(row?.one_way_ms) });
});

test('Cancel stops a run that already shows its first part, and the route before it comes back', async ({ page }) => {
  await open(page, 'explore');
  const home = page.locator('.home');
  const before = (await home.getAttribute('data-from')) ?? '';
  await chooseLagos(page);
  await expect(home).toHaveAttribute('data-run-state', 'partial', { timeout: RUN_TIMEOUT });
  await page.locator('.notice-cancel').click();
  await expect(home).toHaveAttribute('data-run-state', 'cancelled');
  await expect(home).toHaveAttribute('data-from', before);
  await expect(page.locator('.place-box').nth(0).locator('input')).toHaveValue(before);
  await expect(page.locator('.home-why')).toBeVisible();
});
