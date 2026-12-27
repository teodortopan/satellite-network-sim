// The words of every tour, for numbers like the real ones: that a newcomer can read them, and
// that they say the numbers they are given.

import { expect, test } from 'vitest';
import type { RouteSummary } from '../stories/route/data';
import type { PathNow } from '../trip/path';
import { DEFINITIONS, plain, wordsOf, type Rich } from '../ui/definitions';
import { parseFailureStory, type Scenario } from '../stories/failure/data';
import { SITES, storyJson as failureJson } from '../stories/failure/fixture';
import { breakFacts, breakWords, partsOf } from './broken-satellite';
import { changingWords } from './changing-path';
import { failingWords, percent, type FailingFacts } from './many-failures';
import { networkWords } from './one-network';
import { storyJson, SATELLITES } from '../stories/constellation/fixture';
import { Check } from '../data/check';
import { parseConstellationStory } from '../stories/constellation/data';
import { whyWords, type CustomerFacts, type TripFacts } from './why';

const NY = { name: 'New York', lat_deg: 40.7, lon_deg: -74 };
const LONDON = { name: 'London', lat_deg: 51.5, lon_deg: -0.1 };

function path(route: number[], cable: { km: number; ms: number } | null, delay_ms = 21.4): PathNow {
  return {
    route,
    gateway: cable === null ? null : 2,
    parts: [
      { kind: 'up', name: 'Up', km: 912, ms: 3 },
      { kind: 'lasers', name: 'Satellite to satellite', km: 4700, ms: 15.6 },
      { kind: 'down', name: 'Down', km: 820, ms: 2.7 },
      ...(cable === null ? [] : [{ kind: 'cable' as const, name: 'Cable', ...cable, cable: true }]),
    ],
    onward: cable,
    heights_km: { first: 470, last: 470 },
    delay_ms,
  };
}
const trip = (route: number[], cable: { km: number; ms: number } | null, delay_ms?: number): TripFacts => ({
  from: NY,
  to: LONDON,
  path: path(route, cable, delay_ms),
  straight: { km: 5570, light_ms: 18.6, cable_ms: 36.8 },
  exit: cable === null ? null : { name: 'nyc', kind: 'pop', city: 'New York', lat_deg: 40.7, lon_deg: -74 },
  station: cable === null ? null : { name: 'Assumed gateway at PoP lhr (London, GB)', kind: 'gateway', lat_deg: 51.5, lon_deg: -0.1 },
});
const customer: CustomerFacts = { kind: 'known', trip: trip([1], { km: 5570, ms: 36.8 }, 42.3) };
const iceland = trip([1, 2], { km: 3, ms: 0.1 }, 11);

const why = {
  usual: whyWords(trip([1, 2, 3, 4, 5], null), customer, iceland),
  'one satellite': whyWords({ ...trip([1], null, 6), straight: { km: 400, light_ms: 1.3, cable_ms: 2.6 } }, customer, iceland),
  'two satellites, a bent path': whyWords(trip([1, 2], null, 30), { kind: 'waiting' }, iceland),
  'a path slower than a cable': whyWords(trip([1, 2, 3, 4], null, 60), customer, iceland),
  'no customer path': whyWords(trip([1, 2, 3], null), { kind: 'none', why: 'There is none.' }, iceland),
  'a customer quicker than a dish': whyWords(trip([1, 2, 3], null, 50), { kind: 'known', trip: trip([1, 2], { km: 900, ms: 6 }, 40) }, iceland),
  'a quick customer': whyWords(trip([1, 2, 3], null), { kind: 'known', trip: trip([1, 2], { km: 0.4, ms: 0.1 }, 20) }, iceland),
};

const broken = breakWords({ spareTown: 'Madrid', before_ms: 66.6, spare_ms: 81.7, lost_s: { planner: 8, 'local-repair': 0.1, flooding: 0.407 }, round_s: 15 });

const summary = (changes: number, drop_events: number, no_route_total_s: number, delay_median_ms: number): RouteSummary => ({ changes, drop_events, no_route_total_s, delay_median_ms }) as RouteSummary;
const changing = changingWords(
  {
    'lowest-delay': summary(109, 176, 1339, 20.667),
    'keep-until-broken': summary(12, 150, 1176, 21.122),
    'threshold:2ms': summary(33, 153, 1205, 20.889),
    'longest-lived': summary(3, 30, 227, 31.54),
  },
  7200,
  15,
);

const story = parseConstellationStory(storyJson(), new Check('story-constellation.json'), SATELLITES);
const network = networkWords(story, 8395);

const facts: FailingFacts = {
  gone: [84, 840, 2518, 2518],
  first_ms: 21.58,
  tenth: { runs: 30, reach: 1, extra_ms: 0.03 },
  thirds: { runs: 30, reach: 0.944, extra_ms: 2.7 },
  lasers: { runs: 30, reach: 0.996, extra_ms: 1.85 },
  aimed: { runs: 10, reach: 0.7598, extra_ms: 44.8 },
};
const failing = failingWords(facts);

const ALL: Record<string, readonly { title: string; text: Rich }[]> = { ...Object.fromEntries(Object.entries(why).map(([k, v]) => [`why, ${k}`, v])), broken, changing, network, failing };
const read = (steps: readonly { title: string; text: Rich }[], i: number): string => plain(steps[i]?.text ?? []);

for (const [name, steps] of Object.entries(ALL)) {
  test(`the tour "${name}" can be read by a newcomer`, () => {
    for (const { title, text } of steps) {
      const words = `${title} ${plain(text)}`;
      expect(words, 'a term of the simulator').not.toMatch(/\b(planner|flood(ing)?|gateways?|pops?|shells?|black[- ]holes?|topology|replan|hop limit)\b/i);
      expect(words, 'a missing number').not.toMatch(/NaN|undefined|null|Infinity|–/);
      expect(plain(text).split(/\s+/).length, `${title}: ${plain(text)}`).toBeLessThanOrEqual(70);
      // Every explained word is explained, and only once in a step.
      const keys = wordsOf(text);
      for (const key of keys) expect(DEFINITIONS[key].meaning).not.toBe('');
      expect(new Set(keys).size, title).toBe(keys.length);
    }
  });
}

test('every definition is used by a tour', () => {
  const used = new Set(Object.values(ALL).flatMap((steps) => steps.flatMap((s) => wordsOf(s.text))));
  expect(Object.keys(DEFINITIONS).filter((k) => !used.has(k as keyof typeof DEFINITIONS))).toEqual([]);
});

test('the words fit the trip: how many satellites, and whether space is quicker than a cable', () => {
  expect(why.usual.map((s) => s.key)).toEqual(['up', 'across', 'down', 'fast', 'customer', 'cable', 'iceland']);
  expect(read(why.usual, 1)).toContain('can’t see London, so it passes the message on by laser, 4 times.');
  expect(read(why.usual, 3)).toContain('this path comes close');
  expect(read(why.usual, 5)).toContain('5,570 km, and 87% of the time. That is why it takes 42 ms, not 21.');
  expect(why['one satellite'][1]?.title).toBe('Why only one satellite?');
  expect(read(why['one satellite'], 3)).toContain('For places this close it is not');
  expect(read(why['a path slower than a cable'], 3)).toContain('a cable would be quicker');
  expect(why['two satellites, a bent path'][1]?.title).toBe('Why two satellites?');
  expect(read(why['two satellites, a bent path'], 3)).toContain('this path has to bend');
  expect(read(why['two satellites, a bent path'], 4)).toContain('still working');
  expect(read(why['no customer path'], 4)).toContain('There is none.');
  expect(read(why['a customer quicker than a dish'], 5)).toContain('that is even quicker: 40 ms, not 50.');
  expect(why['a quick customer'][5]?.title).toBe('Where does it join the internet?');
});

test('the tours say the numbers they are given', () => {
  expect(read(broken, 3)).toContain('15 seconds apart. It heard the news almost at once, but had to wait 8 seconds');
  expect(read(broken, 4)).toContain('comes down in Madrid. It is longer in space and on the ground, so messages take 82 ms instead of 67.');
  expect(read(changing, 1)).toContain('every 15 seconds');
  expect(read(changing, 2)).toContain('changed the path 109 times by choice, and still the path was cut 176 times');
  expect(read(changing, 3)).toContain('Keep a path until it breaks: 12 changes. Or change only to save more than 2 ms: 33.');
  expect(read(changing, 4)).toContain('cut only 30 times. The price is a detour: usually 32 ms instead of 21.');
  expect(read(network, 0)).toContain('So it takes 8,395.');
  expect(read(failing, 0)).toContain('84 satellites that stopped, picked at random.');
  expect(read(failing, 1)).toContain('That is 840 satellites. In all 30 runs like this one, every pair of cities could still talk.');
  expect(read(failing, 3)).toContain('94% of the connections still work, and the usual one is about 3 ms slower.');
  expect(read(failing, 4)).toContain('only 76% of the connections are left, and the usual one is 45 ms slower.');
});

test('what the broken satellite’s tour says comes from the run: before, the spare path, the losses', () => {
  const json = failureJson() as { scenarios: { lanes: Record<string, unknown[][]> }[] };
  const lane = json.scenarios[0]?.lanes['local-repair'] as unknown[][];
  lane[2] = [12, 20, 'delivered', null, null, 81.7, [0, 2, 3], 3, 2];
  const scenario = parseFailureStory(json, new Check('story-failure.json'), 4, SITES, 420).scenarios[0] as Scenario;
  scenario.measures.flooding.lost_s = 0.4;
  expect(breakFacts(scenario, SITES, 15)).toEqual({ spareTown: 'Gateway', before_ms: 66.5, spare_ms: 81.7, lost_s: { planner: 2, 'local-repair': 2, flooding: 0.4 }, round_s: 15 });
  expect(partsOf(scenario.before.legs).reduce((sum, p) => sum + p.ms, 0)).toBeCloseTo(scenario.before.one_way_ms, 6);
});

test('a share is never called all of them while something is missing', () => {
  expect(percent(0.996)).toBe('more than 99%');
  expect(percent(0.944)).toBe('94%');
  expect(percent(1)).toBe('100%');
  const almost = failingWords({ ...facts, tenth: { ...facts.tenth, reach: 0.985 } });
  expect(read(almost, 1)).toContain('In 30 runs like this one, 99% of the pairs of cities could still talk.');
});
