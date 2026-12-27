// The numbers the tours say, against the engine's files: in the words, in the bars and in the
// data drawer. That the tours can be read and walked is plain.spec.ts; the exact wording for
// other numbers is a unit test (src/tours/words.test.ts).

import { expect, test, type Page } from '@playwright/test';
import { open, parseCsv, readCommittedCsv, readCsv, readData, readResult } from './helpers';

const sites = (readData('sites.json') as { sites: { name: string; kind: string; city?: string }[] }).sites;
const whole = (v: string | number | undefined): string => Math.round(Number(v)).toLocaleString('en-US');
const times = (n: string): string => (n === '1' ? 'once' : n === '2' ? 'twice' : `${n} times`);

/** The words of one step of the tour that is open. */
async function words(page: Page, step: number): Promise<string> {
  await page.locator('.steps button').nth(step - 1).click();
  await expect(page.locator('.tour')).toHaveAttribute('data-step', String(step));
  return (await page.locator('.tour-text').textContent()) ?? '';
}
const bars = (page: Page): Promise<string[]> => page.locator('.bars dd').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.value ?? ''));
const parts = (page: Page): Promise<number[]> => page.locator('.trip-bar li').evaluateAll((all) => all.map((e) => Number((e as HTMLElement).dataset.ms)));
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

test('why: the parts of both trips are the engine’s, and add up to the times in the words', async ({ page }) => {
  interface Trips {
    sources: { routes: string };
    settings: { start_utc: string };
    directions: { from: number; to: number; exit: number | null; straight: { light_ms: number } }[];
  }
  await open(page, 'why');
  const customer = readData('story-customer.json') as Trips;
  const name = (i: number | null | undefined): string => sites[i ?? -1]?.name ?? '';
  const row = (file: string, direction: Trips['directions'][number] | undefined, utc: string): Record<string, string> | undefined =>
    readCsv(file).find((r) => r.from === name(direction?.from) && r.to === name(direction?.to) && r.strategy === 'lowest-delay' && r.utc === utc);

  const steps = await page.locator('.steps button').count();
  expect(steps).toBe(7);
  const run = readData('story-try.json') as Trips;
  const dish = row(run.sources.routes, run.directions[0], run.settings.start_utc);
  expect(await words(page, 3)).toContain(`The whole trip took ${Number(dish?.one_way_ms).toFixed(1)} ms.`);
  const inSpace = await parts(page);
  expect(sum(inSpace)).toBeCloseTo(Number(dish?.one_way_ms), 6);

  const home = row(customer.sources.routes, customer.directions[0], customer.settings.start_utc);
  const text = await words(page, 6);
  expect(text).toContain(`${whole(home?.one_way_ms)} ms, not ${whole(dish?.one_way_ms)}.`);
  expect(text).toContain(sites[customer.directions[0]?.exit ?? -1]?.city ?? 'no exit point');
  expect(sum(await parts(page))).toBeCloseTo(Number(home?.one_way_ms), 6);
});

test('a broken satellite: the losses and the travel times are the engine’s', async ({ page }) => {
  const story = readData('story-failure.json') as {
    from: number;
    scenarios: { scenario: string; sources: { measures: string; events: string }; failure_s: number; failed: { satellites: number[] }; before: { one_way_ms: number } }[];
  };
  const scenario = story.scenarios.find((s) => s.scenario === 'route-satellite');
  if (scenario === undefined) throw new Error('no broken satellite in the export');
  const measures = readCsv(scenario.sources.measures);
  const lost = (reaction: string): number => Number(measures.find((r) => r.reaction === reaction)?.lost_s);
  const events = readCsv(scenario.sources.events);
  const before = events.find((r) => r.reaction === 'planner' && Number(r.start_s) < scenario.failure_s && Number(r.end_s) >= scenario.failure_s);
  const spare = events.find((r) => r.reaction === 'local-repair' && Number(r.start_s) > scenario.failure_s && r.state === 'delivered');

  await open(page, 'broken-satellite');
  // The words of the first step are about two satellites and a station in London.
  expect(before?.route?.split(' ')).toHaveLength(2);
  expect(before?.gateway).toContain('London');
  await words(page, 1);
  expect(sum(await parts(page))).toBeCloseTo(scenario.before.one_way_ms, 6);
  expect(await words(page, 4)).toContain(`had to wait ${whole(lost('planner'))} seconds for its next round`);
  expect(await words(page, 5)).toContain(`take ${whole(spare?.one_way_ms)} ms instead of ${whole(before?.one_way_ms)}.`);
  await words(page, 7);
  expect((await bars(page)).map(Number)).toEqual([lost('local-repair'), lost('flooding'), lost('planner')]);
  // "Why did the spare path lose the least?"
  expect(lost('local-repair')).toBeLessThan(Math.min(lost('flooding'), lost('planner')));
});

test('changing path: each rule’s changes, breaks and time without a connection are the engine’s', async ({ page }) => {
  const story = readData('story-route.json') as { sources: { summary: string }; directions: { from: number; to: number }[] };
  const lines = readResult(story.sources.summary).split('\n');
  const [from, to] = [sites[story.directions[0]?.from ?? 0]?.name ?? '', sites[story.directions[0]?.to ?? 0]?.name ?? ''];
  const start = lines.findIndex((l) => l.trim().startsWith(`${from} -> ${to} (`));
  const of = (rule: string): { changes: string; cuts: string; without: number } => {
    const own = lines.findIndex((l, i) => i > start && l.trim().startsWith(`${rule}: ok `));
    const block = lines.slice(own, own + 9).join('\n');
    const counts = /counts: bad (\d+), increases (\d+)/.exec(block);
    const none = /no route: ([^;]+); drop events (\d+)/.exec(block);
    const without = [...(none?.[1] ?? '').matchAll(/ ([\d.]+) s/g)].reduce((s, m) => s + Number(m[1]), 0);
    return { changes: whole(Number(counts?.[1]) + Number(counts?.[2])), cuts: none?.[2] ?? '', without };
  };
  await open(page, 'changing-path');
  const fastest = of('lowest-delay');
  expect(await words(page, 3)).toContain(`changed the path ${times(fastest.changes)} by choice, and still the path was cut ${times(fastest.cuts)}`);
  expect(await words(page, 4)).toContain(`until it breaks: ${of('keep-until-broken').changes} change${of('keep-until-broken').changes === '1' ? '' : 's'}. Or change only to save more than 2 ms: ${of('threshold:2ms').changes}.`);
  expect(await words(page, 5)).toContain(`cut only ${times(of('longest-lived').cuts)}.`);
  await words(page, 6);
  const rules = ['lowest-delay', 'keep-until-broken', 'threshold:2ms', 'longest-lived'];
  expect((await bars(page)).map(Number)).toEqual(rules.map((r) => of(r).without));
});

test('one network: the groups and links are the engine’s, and each group really is one network', async ({ page }) => {
  const placed = readCsv('constellation.csv').filter((r) => r.plane_index !== '');
  const group = new Map(placed.map((r) => [r.norad_cat_id, r.shell]));
  const sizes = new Map<string, number>();
  for (const r of placed) sizes.set(r.shell ?? '', (sizes.get(r.shell ?? '') ?? 0) + 1);

  // "A laser here only joins satellites of the same group ... that leaves n networks in space."
  const parent = new Map<string, string>(placed.map((r) => [r.norad_cat_id ?? '', r.norad_cat_id ?? '']));
  const root = (x: string): string => {
    let at = x;
    while (parent.get(at) !== at) {
      const up = parent.get(parent.get(at) ?? at) ?? at;
      parent.set(at, up);
      at = up;
    }
    return at;
  };
  for (const l of readCsv('links-three.csv')) {
    const [a, b] = [l.norad_cat_id_a ?? '', l.norad_cat_id_b ?? ''];
    if (!parent.has(a) || !parent.has(b)) continue;
    expect(group.get(a)).toBe(group.get(b));
    parent.set(root(a), root(b));
  }
  const pieces = new Set([...parent.keys()].map(root));
  expect(pieces.size, 'networks in space').toBe(sizes.size);

  await open(page, 'one-network');
  expect(await words(page, 1)).toContain(`So it takes ${whole(placed.length)}.`);
  expect(await words(page, 6)).toContain(`That leaves ${pieces.size} networks in space, the largest with ${whole(Math.max(...sizes.values()))} satellites.`);
  await words(page, 5);
  const links = (readData('story-constellation.json') as { patterns: { links: number }[] }).patterns.map((p) => p.links).sort((a, b) => a - b);
  expect((await bars(page)).map(Number)).toEqual(links);
});

test('many failures: what is gone is in the engine’s files, what is left in the committed averages', async ({ page }) => {
  const story = readData('story-resilience.json') as { steps: { scenario: string; share: number; sources: { failures: string; routes: string }; routes: { from: number; to: number }[] }[] };
  const step = (scenario: string, share: number): (typeof story.steps)[number] => {
    const found = story.steps.find((s) => s.scenario === scenario && s.share === share);
    if (found === undefined) throw new Error(`no step ${scenario} ${share}`);
    return found;
  };
  const gone = (scenario: string, share: number): string => whole(readCsv(step(scenario, share).sources.failures).filter((r) => r.kind === 'satellite').length);
  const averages = readCommittedCsv('docs/phase-4-data/recovery_summary.csv');
  const mean = (scenario: string, share: string): Record<string, string> | undefined =>
    averages.find((r) => r.group === scenario && r.scenario === scenario && r.pattern === 'three' && Number(r.share) === Number(share) && r.repoint === 'off');

  await open(page, 'many-failures');
  const first = step('random-satellites', 0.01);
  const [from, to] = [sites[first.routes[0]?.from ?? 0]?.name, sites[first.routes[0]?.to ?? 0]?.name];
  const after = parseCsv(readResult(first.sources.routes)).find((r) => r.reaction === 'reference' && r.from === from && r.to === to);
  expect(await words(page, 1)).toContain(`${gone('random-satellites', 0.01)} satellites that stopped`);
  expect(await words(page, 1)).toContain(`still takes ${whole(after?.one_way_ms)} ms`);
  expect(await words(page, 2)).toContain(`That is ${gone('random-satellites', 0.1)} satellites. In all ${mean('random-satellites', '0.1')?.runs ?? ''} runs`);
  expect(Number(mean('random-satellites', '0.1')?.reach_reference_mean)).toBe(1);
  const three = mean('random-satellites', '0.3');
  expect(await words(page, 4)).toContain(`Now ${gone('random-satellites', 0.3)} are gone, and holes open. ${whole(100 * Number(three?.reach_reference_mean))}% of the connections still work, and the usual one is about ${whole(three?.extra_median_ms_mean)} ms slower.`);
  const aimed = mean('attack', '0.3');
  expect(gone('attack', 0.3), 'the same number').toBe(gone('random-satellites', 0.3));
  expect(await words(page, 5)).toContain(`only ${whole(100 * Number(aimed?.reach_reference_mean))}% of the connections are left, and the usual one is ${whole(aimed?.extra_median_ms_mean)} ms slower.`);
  await words(page, 6);
  expect((await bars(page)).map(Number)).toEqual([mean('random-lasers', '0.3'), three, aimed].map((r) => Number(r?.reach_reference_mean)));
});
