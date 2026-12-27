// The saved route runs (dashboard/data-format.md), read and checked: story-try.json, one file
// with both directions of the landing page's run; story-customer.json, the same for what a
// customer gets (the realistic model); and story-route.json, which names one file
// per direction (story-route-<n>.json), so a page loads only the direction it shows.

import type { Check, JsonObject } from '../../data/check';
import type { Site } from '../../data/common';

/** A run of steps with the same route: both ends included, in steps from the run's start. */
export interface RouteInterval {
  first_s: number;
  last_s: number;
  route: number[];
  gateway: number | null;
}

export type DropElement =
  | { kind: 'satellite'; sat: number }
  | { kind: 'link'; a: number; b: number; reason: string }
  | { kind: 'city' | 'gateway'; site: number };

export interface Drop {
  start_s: number;
  length_s: number;
  cause: string;
  element: DropElement | null;
}

export interface RouteSummary {
  ok_steps: number;
  steps: number;
  delay_median_ms: number | null;
  bad_changes: number;
  increases: number;
  breaks: number;
  recoveries: number;
  drop_events: number;
  no_route_s: Record<string, number>;
  changes: number;
  no_route_total_s: number;
}

/** The parts of the path at every step: one entry per step, null where the rule has no route. */
export interface LegSeries {
  /** The sender's dish to the first satellite. */
  up_km: readonly (number | null)[];
  up_ms: readonly (number | null)[];
  /** All the laser links together, 0 with one satellite. */
  lasers_km: readonly (number | null)[];
  lasers_ms: readonly (number | null)[];
  /** The last satellite to the receiving dish, or to the gateway in the realistic model. */
  down_km: readonly (number | null)[];
  down_ms: readonly (number | null)[];
  /** The gateway to the sender's home PoP, and on to the destination. Null in the best case. */
  cable_to_exit_km: readonly (number | null)[] | null;
  cable_to_exit_ms: readonly (number | null)[] | null;
  cable_from_exit_km: readonly (number | null)[] | null;
  cable_from_exit_ms: readonly (number | null)[] | null;
  /** Heights of the first and last satellite above the ground. */
  first_height_km: readonly (number | null)[];
  last_height_km: readonly (number | null)[];
}

/** The great circle between the two places; light over it, and light in a cable over it. */
export interface Straight {
  km: number;
  light_ms: number;
  cable_ms: number;
}

export interface StrategyRun {
  intervals: RouteInterval[];
  /** The delay at every step (index = step), null without a route. */
  delay_ms: (number | null)[];
  /** Null where the file has none (data-format.md says which runs have them). */
  legs: LegSeries | null;
  drops: Drop[];
  /** Null while the run is still being worked out. */
  summary: RouteSummary | null;
}

export interface Direction {
  from: number;
  to: number;
  /** Null where the file has no legs, or while no route is known. */
  straight: Straight | null;
  /** The sender's home PoP, a site: where its traffic joins the internet. Null in the best case. */
  exit: number | null;
  strategies: Record<string, StrategyRun>;
}

export interface RouteRunInfo {
  sources: { routes: string; drops: string; summary: string };
  settings: { model: string; pattern: string; replan_s: number; planner: string; start_utc: string; duration_s: number; step_s: number; strategies: string[] };
  run_start_s: number;
}

export interface RouteStory extends RouteRunInfo {
  directions: Direction[];
}

/** A direction of story-route.json and the file with its data. */
export interface DirectionEntry {
  from: number;
  to: number;
  file: string;
}

export interface RouteIndex extends RouteRunInfo {
  directions: DirectionEntry[];
}

/** The parts every path has, and those only a realistic one has. */
export const PATH_LEGS = ['up_km', 'up_ms', 'lasers_km', 'lasers_ms', 'down_km', 'down_ms', 'first_height_km', 'last_height_km'] as const;
export const CABLE_LEGS = ['cable_to_exit_km', 'cable_to_exit_ms', 'cable_from_exit_km', 'cable_from_exit_ms'] as const;

const SUMMARY_COUNTS = ['ok_steps', 'steps', 'bad_changes', 'increases', 'breaks', 'recoveries', 'drop_events', 'changes'] as const;

function siteOf(c: Check, sites: readonly Site[], v: unknown, p: string, kind: Site['kind']): number {
  const i = c.index(v, sites.length, p, 'sites');
  const s = sites[i] as Site;
  if (s.kind !== kind) c.fail(p, `is site ${i}, a ${s.kind}, not a ${kind}`);
  return i;
}

/** Everything of a route file but its directions. */
function parseInfo(root: JsonObject, c: Check, window_s: number): RouteRunInfo {
  const get = (o: JsonObject, key: string, path: string): unknown => c.field(o, key, path);
  const str = (o: JsonObject, key: string, path: string): string => c.string(get(o, key, path), `${path}.${key}`);
  const s = c.object(get(root, 'settings', ''), 'settings');
  const settings = {
    model: str(s, 'model', 'settings'),
    pattern: str(s, 'pattern', 'settings'),
    replan_s: c.number(get(s, 'replan_s', 'settings'), 'settings.replan_s'),
    planner: str(s, 'planner', 'settings'),
    start_utc: str(s, 'start_utc', 'settings'),
    duration_s: c.integer(get(s, 'duration_s', 'settings'), 'settings.duration_s'),
    step_s: c.integer(get(s, 'step_s', 'settings'), 'settings.step_s'),
    strategies: c.list(get(s, 'strategies', 'settings'), 'settings.strategies', (v, p) => c.string(v, p)),
  };
  // Steps are seconds only at a 1 s step (data-format.md: the state at t is that of step floor(t)).
  if (settings.step_s !== 1) c.fail('settings.step_s', `is ${settings.step_s}; this page reads 1 s steps`);
  if (settings.strategies.length === 0) c.fail('settings.strategies', 'is empty');
  const run_start_s = c.number(get(root, 'run_start_s', ''), 'run_start_s');
  if (settings.duration_s <= 0 || run_start_s < 0 || run_start_s + settings.duration_s > window_s) {
    c.fail('settings.duration_s', `runs from ${run_start_s} s for ${settings.duration_s} s, outside the position window`);
  }
  const so = c.object(get(root, 'sources', ''), 'sources');
  return {
    sources: { routes: str(so, 'routes', 'sources'), drops: str(so, 'drops', 'sources'), summary: str(so, 'summary', 'sources') },
    settings,
    run_start_s,
  };
}

/** One direction at `path` of a file: every strategy named, `steps` steps each. */
function parseDirection(
  value: unknown,
  path: string,
  c: Check,
  names: readonly string[],
  steps: number,
  satellites: number,
  sites: readonly Site[],
): Direction {
  const get = (o: JsonObject, key: string, p: string): unknown => c.field(o, key, p);
  const at = (key: string): string => (path === '' ? key : `${path}.${key}`);
  const sat = (v: unknown, p: string): number => c.index(v, satellites, p, 'satellites');
  const site = (v: unknown, p: string, kind: Site['kind']): number => siteOf(c, sites, v, p, kind);

  const element = (v: unknown, p: string): DropElement => {
    const a = c.array(v, p);
    const kind = c.oneOf(a[0], ['satellite', 'link', 'city', 'gateway'] as const, `${p}[0]`);
    switch (kind) {
      case 'satellite':
        return { kind, sat: sat(a[1], `${p}[1]`) };
      case 'link':
        return { kind, a: sat(a[1], `${p}[1]`), b: sat(a[2], `${p}[2]`), reason: c.string(a[3], `${p}[3]`) };
      case 'city':
      case 'gateway':
        return { kind, site: site(a[1], `${p}[1]`, kind) };
    }
  };

  const legSeries = (v: unknown, p: string, delay_ms: readonly (number | null)[], cables: boolean): LegSeries => {
    const o = c.object(v, p);
    const series = (key: string): (number | null)[] =>
      c.array(get(o, key, p), `${p}.${key}`, steps).map((x, i) => {
        const q = `${p}.${key}[${i}]`;
        if ((x === null) !== (delay_ms[i] === null)) c.fail(q, x === null ? 'is null at a step with a route' : 'should be null at a step without a route');
        return c.orNull(x, (n) => c.number(n, q));
      });
    const cable = (key: string): (number | null)[] | null => {
      if (cables) return series(key);
      if (get(o, key, p) !== null) c.fail(`${p}.${key}`, 'should be null in a direction without an exit');
      return null;
    };
    const legs = {} as Record<(typeof PATH_LEGS)[number], (number | null)[]>;
    for (const key of PATH_LEGS) legs[key] = series(key);
    const wires = {} as Record<(typeof CABLE_LEGS)[number], (number | null)[] | null>;
    for (const key of CABLE_LEGS) wires[key] = cable(key);
    return { ...legs, ...wires };
  };

  const run = (v: unknown, p: string, cables: boolean): StrategyRun => {
    const o = c.object(v, p);
    const intervals = c.list(get(o, 'intervals', p), `${p}.intervals`, (x, q) => {
      const a = c.array(x, q, 4);
      return {
        first_s: c.integer(a[0], `${q}[0]`),
        last_s: c.integer(a[1], `${q}[1]`),
        route: c.list(a[2], `${q}[2]`, sat),
        gateway: c.orNull(a[3], (g) => site(g, `${q}[3]`, 'gateway')),
      };
    });
    // In time order, apart, inside the run: the binary searches of state.ts rely on it.
    let next = 0;
    intervals.forEach((iv, i) => {
      if (iv.first_s < next || iv.last_s < iv.first_s || iv.last_s >= steps) {
        c.fail(`${p}.intervals[${i}]`, `should start at step ${next} or later, end at or after its start and before step ${steps}`);
      }
      next = iv.last_s + 1;
    });
    const delay_ms = c
      .array(get(o, 'delay_ms', p), `${p}.delay_ms`, steps)
      .map((x, i) => c.orNull(x, (d) => c.number(d, `${p}.delay_ms[${i}]`)));
    const legs = c.orNull(get(o, 'legs', p), (x) => legSeries(x, `${p}.legs`, delay_ms, cables));
    const drops = c.list(get(o, 'drops', p), `${p}.drops`, (x, q) => {
      const a = c.array(x, q, 4);
      return {
        start_s: c.number(a[0], `${q}[0]`),
        length_s: c.number(a[1], `${q}[1]`),
        cause: c.string(a[2], `${q}[2]`),
        element: c.orNull(a[3], (e) => element(e, `${q}[3]`)),
      };
    });
    let free = 0;
    drops.forEach((d, i) => {
      if (d.start_s < free || !(d.length_s > 0) || d.start_s >= steps) {
        c.fail(`${p}.drops[${i}]`, `should start at ${free} s or later, inside the run, and last a while`);
      }
      free = d.start_s + d.length_s;
    });
    const so = c.object(get(o, 'summary', p), `${p}.summary`);
    const sp = `${p}.summary`;
    const counts = {} as Record<(typeof SUMMARY_COUNTS)[number], number>;
    for (const key of SUMMARY_COUNTS) counts[key] = c.integer(get(so, key, sp), `${sp}.${key}`);
    if (counts.steps !== steps) c.fail(`${sp}.steps`, `is ${counts.steps}, but the run has ${steps} steps`);
    const causes = c.object(get(so, 'no_route_s', sp), `${sp}.no_route_s`);
    const no_route_s: Record<string, number> = {};
    for (const [cause, seconds] of Object.entries(causes)) no_route_s[cause] = c.number(seconds, `${sp}.no_route_s.${cause}`);
    return {
      intervals,
      delay_ms,
      legs,
      drops,
      summary: {
        ...counts,
        delay_median_ms: c.orNull(get(so, 'delay_median_ms', sp), (x) => c.number(x, `${sp}.delay_median_ms`)),
        no_route_s,
        no_route_total_s: c.number(get(so, 'no_route_total_s', sp), `${sp}.no_route_total_s`),
      },
    };
  };

  const o = c.object(value, path);
  const so = c.object(get(o, 'strategies', path), at('strategies'));
  const exit = c.orNull(get(o, 'exit', path), (v) => site(v, at('exit'), 'pop'));
  const straight = c.orNull(get(o, 'straight', path), (v) => {
    const line = c.object(v, at('straight'));
    const num = (key: string): number => c.number(get(line, key, at('straight')), `${at('straight')}.${key}`);
    return { km: num('km'), light_ms: num('light_ms'), cable_ms: num('cable_ms') };
  });
  const strategies: Record<string, StrategyRun> = {};
  for (const name of names) strategies[name] = run(get(so, name, at('strategies')), `${at('strategies')}.${name}`, exit !== null);
  return { from: site(get(o, 'from', path), at('from'), 'city'), to: site(get(o, 'to', path), at('to'), 'city'), straight, exit, strategies };
}

/** A run with its directions in the same file (story-try.json, story-customer.json). */
export function parseRouteStory(value: unknown, c: Check, satellites: number, sites: readonly Site[], window_s: number): RouteStory {
  const root = c.object(value, '');
  const info = parseInfo(root, c, window_s);
  const { strategies, duration_s } = info.settings;
  const directions = c.list(c.field(root, 'directions', ''), 'directions', (v, p) => parseDirection(v, p, c, strategies, duration_s + 1, satellites, sites));
  if (directions.length === 0) c.fail('directions', 'is empty');
  return { ...info, directions };
}

/** story-route.json: the run and the file of each direction. */
export function parseRouteIndex(value: unknown, c: Check, sites: readonly Site[], window_s: number): RouteIndex {
  const root = c.object(value, '');
  const info = parseInfo(root, c, window_s);
  const directions = c.list(c.field(root, 'directions', ''), 'directions', (v, p) => {
    const o = c.object(v, p);
    return {
      from: siteOf(c, sites, c.field(o, 'from', p), `${p}.from`, 'city'),
      to: siteOf(c, sites, c.field(o, 'to', p), `${p}.to`, 'city'),
      file: c.string(c.field(o, 'file', p), `${p}.file`),
    };
  });
  if (directions.length === 0) c.fail('directions', 'is empty');
  return { ...info, directions };
}

/** The file of one direction of story-route.json, refused if it is another direction's. */
export function parseDirectionFile(value: unknown, c: Check, index: RouteIndex, entry: DirectionEntry, satellites: number, sites: readonly Site[]): Direction {
  const d = parseDirection(value, '', c, index.settings.strategies, index.settings.duration_s + 1, satellites, sites);
  if (d.from !== entry.from || d.to !== entry.to) c.fail('from', `and to are ${d.from} and ${d.to}, but story-route.json says ${entry.from} and ${entry.to}`);
  return d;
}
