// The routing program's routes CSV, legs CSV, drops CSV and summary turned into the route story's
// directions, exactly as python/export_dashboard.py route_story writes story-route.json
// (dashboard/data-format.md "story-route.json"), in the parsed types of stories/route/data.ts.
// Values worked out here, as in the export: the steps each route interval spans, the changes
// (bad plus increases) and the total time without a route. Everything else is copied. Anything
// that is not what the program writes is refused with the file, the row and the reason.

import {
  CABLE_LEGS,
  PATH_LEGS,
  type Direction,
  type Drop,
  type DropElement,
  type LegSeries,
  type RouteInterval,
  type RouteSummary,
  type Straight,
  type StrategyRun,
} from '../stories/route/data';
import { utcSeconds } from './run';

/** The routes CSV columns the converter reads (apps/routing/run.hpp kRoutesColumns, in order). */
export const ROUTES_COLUMNS = [
  'utc',
  'from',
  'to',
  'role',
  'pattern',
  'model',
  'strategy',
  'status',
  'drop_cause',
  'one_way_ms',
  'ideal_ms',
  'laser_hops',
  'route',
  'first_norad_cat_id',
  'last_norad_cat_id',
  'serving_norad_cat_id',
  'gateway',
  'gateway_source',
  'home_pop',
  'plan',
  'backup_ms',
] as const;

/** The drops CSV columns (kDropsColumns). */
export const DROPS_COLUMNS = [
  'start_utc',
  'length_s',
  'from',
  'to',
  'role',
  'pattern',
  'model',
  'strategy',
  'cause',
  'satellite_norad_cat_id',
  'link_norad_cat_id_a',
  'link_norad_cat_id_b',
  'link_down_reason',
  'site',
  'site_kind',
] as const;

/** The legs CSV columns (apps/routing/legs.hpp kLegsColumns): one row per ok row of the routes CSV. */
export const LEGS_COLUMNS = [
  'utc',
  'from',
  'to',
  'model',
  'strategy',
  'up_km',
  'up_ms',
  'lasers_km',
  'lasers_ms',
  'down_km',
  'down_ms',
  'cable_to_exit_km',
  'cable_to_exit_ms',
  'cable_from_exit_km',
  'cable_from_exit_ms',
  'first_height_km',
  'last_height_km',
  'straight_km',
  'straight_light_ms',
  'straight_cable_ms',
] as const;

/** Catalogue numbers and names to the indices of the exported files; undefined if unknown. */
export interface Lookups {
  satellite: (norad: number) => number | undefined;
  city: (name: string) => number | undefined;
  gateway: (name: string) => number | undefined;
  /** A PoP by its code. */
  pop: (code: string) => number | undefined;
}

export interface EngineOutput {
  routesCsv: string;
  dropsCsv: string;
  legsCsv: string;
  summary: string;
}

export interface RunShape {
  /** The run's directions as (from, to) city names, in the routes CSV's order. */
  directions: readonly (readonly [string, string])[];
  strategies: readonly string[];
  start_utc: string;
  /** At a 1 s step, so a step is a second (the route story's rule). */
  duration_s: number;
}

export class EngineOutputError extends Error {
  constructor(
    file: string,
    where: string,
    problem: string,
  ) {
    super(`${file}${where === '' ? '' : `, ${where}`}: ${problem}`);
    this.name = 'EngineOutputError';
  }
}

type Row = Record<string, string>;

/** RFC 4180, as apps/common/csv.hpp writes it: one header, every row with every field. */
export function parseCsv(text: string, columns: readonly string[], file: string): Row[] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  let i = 0;
  const end = (): void => {
    record.push(field);
    records.push(record);
    field = '';
    record = [];
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') {
        quoted = false;
        i += 1;
        if (i < text.length && text[i] !== ',' && text[i] !== '\n') {
          throw new EngineOutputError(file, `line ${records.length + 1}`, 'text after a closing quote');
        }
        continue;
      }
      field += c;
      i += 1;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      record.push(field);
      field = '';
    } else if (c === '\n') end();
    else if (c === '\r') throw new EngineOutputError(file, `line ${records.length + 1}`, 'a carriage return');
    else field += c;
    i += 1;
  }
  if (quoted) throw new EngineOutputError(file, `line ${records.length + 1}`, 'a quote that does not close');
  if (field !== '' || record.length > 0) {
    throw new EngineOutputError(file, `line ${records.length + 1}`, 'the last line has no line end');
  }
  const header = records.shift();
  if (header === undefined) throw new EngineOutputError(file, '', 'is empty');
  if (header.join(',') !== columns.join(',')) {
    throw new EngineOutputError(file, 'header', `is "${header.join(',')}", expected "${columns.join(',')}"`);
  }
  return records.map((r, k) => {
    if (r.length !== columns.length) {
      throw new EngineOutputError(file, `row ${k + 1}`, `has ${r.length} fields, expected ${columns.length}`);
    }
    const row: Row = {};
    columns.forEach((name, j) => (row[name] = r[j] as string));
    return row;
  });
}

const DECIMAL = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/;
const WHOLE = /^\d+$/;

function decimal(text: string, file: string, where: string, what: string): number {
  if (!DECIMAL.test(text)) throw new EngineOutputError(file, where, `${what} "${text}" is not a number`);
  return Number(text);
}

function whole(text: string, file: string, where: string, what: string): number {
  if (!WHOLE.test(text)) throw new EngineOutputError(file, where, `${what} "${text}" is not a whole number`);
  return Number(text);
}

// ---------------------------------------------------------------------------------------
// The summary, read as python/run_phase3.py parse_summary reads it.
// ---------------------------------------------------------------------------------------
const DIRECTION = /^ {4}(\S.*) -> (.*) \((\w+), (\d+) km, lower bound ([\d.]+) ms\)$/;
const STRATEGY = /^ {6}(\S+): ok (\d+) of (\d+) steps; plans (\d+) \(kept (\d+), replaced (\d+), none (\d+)\)$/;
const MEASURE = /^ {8}([a-z ]+): (.*)$/;
const COUNTS = /counts: bad (\d+), increases (\d+), breaks (\d+), recoveries (\d+)$/;
const QUANTILES =
  /^min (-?[\d.]+)[^,]*, p5 (-?[\d.]+)[^,]*, median (-?[\d.]+)[^,]*, p95 (-?[\d.]+)[^,]*, max (-?[\d.]+)[^(]*\((\d+)\)$/;

interface LaneSummary {
  ok?: number;
  steps?: number;
  bad?: number;
  increases?: number;
  breaks?: number;
  recoveries?: number;
  median?: number | null;
  drop_s?: Record<string, number>;
  drop_events?: number;
}

/** (from, to, strategy) joined by tabs -> what the summary says of that lane. */
export function readSummary(text: string): Map<string, LaneSummary> {
  const file = 'summary';
  const lanes = new Map<string, LaneSummary>();
  let direction: [string, string] | null = null;
  let lane: LaneSummary | null = null;
  text.split('\n').forEach((line, k) => {
    const where = `line ${k + 1}`;
    let m: RegExpExecArray | null;
    if ((m = DIRECTION.exec(line)) !== null) {
      direction = [m[1] as string, m[2] as string];
      lane = null;
    } else if (direction !== null && (m = STRATEGY.exec(line)) !== null) {
      lane = { ok: Number(m[2]), steps: Number(m[3]) };
      lanes.set([...direction, m[1] as string].join('\t'), lane);
    } else if (lane !== null && (m = MEASURE.exec(line)) !== null) {
      const what = m[1] as string;
      const value = m[2] as string;
      if (what === 'path changes per hour') {
        const c = COUNTS.exec(value);
        if (c === null) throw new EngineOutputError(file, where, 'no change counts');
        lane.bad = Number(c[1]);
        lane.increases = Number(c[2]);
        lane.breaks = Number(c[3]);
        lane.recoveries = Number(c[4]);
      } else if (what === 'no route') {
        const at = value.lastIndexOf('; drop events ');
        if (at < 0) throw new EngineOutputError(file, where, 'no drop events');
        lane.drop_events = whole(value.slice(at + '; drop events '.length), file, where, 'drop events');
        lane.drop_s = {};
        for (const [, cause, seconds] of value.slice(0, at).matchAll(/([a-z_]+) ([\d.]+) s/g)) {
          lane.drop_s[cause as string] = Number(seconds);
        }
      } else if (what === 'delay') {
        if (value.trim() === 'none') lane.median = null;
        else {
          const q = QUANTILES.exec(value.trim());
          if (q === null) throw new EngineOutputError(file, where, `cannot read the delay "${value}"`);
          lane.median = Number(q[3]);
        }
      }
    }
  });
  return lanes;
}

function summaryOf(lane: LaneSummary | undefined, where: string): RouteSummary {
  const need = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) throw new EngineOutputError('summary', where, `has no ${what}`);
    return value;
  };
  const bad = need(lane?.bad, 'change counts');
  const increases = need(lane?.increases, 'change counts');
  const no_route_s = need(lane?.drop_s, 'no route line');
  let total = 0;
  for (const seconds of Object.values(no_route_s)) total += seconds;
  return {
    ok_steps: need(lane?.ok, 'strategy line'),
    steps: need(lane?.steps, 'strategy line'),
    delay_median_ms: need(lane?.median, 'delay line'),
    bad_changes: bad,
    increases,
    changes: bad + increases,
    breaks: need(lane?.breaks, 'change counts'),
    recoveries: need(lane?.recoveries, 'change counts'),
    drop_events: need(lane?.drop_events, 'no route line'),
    no_route_s,
    no_route_total_s: total,
  };
}

// ---------------------------------------------------------------------------------------
// The directions.
// ---------------------------------------------------------------------------------------
function lookup(found: number | undefined, file: string, where: string, what: string): number {
  if (found === undefined) throw new EngineOutputError(file, where, `${what} is not in the exported files`);
  return found;
}

function sameRoute(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function dropElement(r: Row, lookups: Lookups, where: string): DropElement | null {
  const file = 'drops CSV';
  const sat = (text: string): number =>
    lookup(lookups.satellite(whole(text, file, where, 'satellite')), file, where, `satellite ${text}`);
  if (r.satellite_norad_cat_id !== '') return { kind: 'satellite', sat: sat(r.satellite_norad_cat_id as string) };
  if (r.link_norad_cat_id_a !== '') {
    return {
      kind: 'link',
      a: sat(r.link_norad_cat_id_a as string),
      b: sat(r.link_norad_cat_id_b as string),
      reason: r.link_down_reason as string,
    };
  }
  if (r.site !== '') {
    const name = r.site as string;
    if (r.site_kind === 'city') return { kind: 'city', site: lookup(lookups.city(name), file, where, `city ${name}`) };
    if (r.site_kind === 'gateway') {
      return { kind: 'gateway', site: lookup(lookups.gateway(name), file, where, `gateway ${name}`) };
    }
    throw new EngineOutputError(file, where, `site kind "${r.site_kind ?? ''}" is not city or gateway`);
  }
  return null;
}

const laneKey = (from: string, to: string, strategy: string): string => [from, to, strategy].join('\t');

/** The rows of a CSV by direction and strategy; a row of another one is refused. */
function byLane(rows: readonly Row[], shape: RunShape, file: string): Map<string, Row[]> {
  const lanes = new Map<string, Row[]>(shape.directions.flatMap(([a, b]) => shape.strategies.map((s) => [laneKey(a, b, s), []])));
  rows.forEach((r, k) => {
    const name = laneKey(r.from as string, r.to as string, r.strategy as string);
    const list = lanes.get(name);
    if (list === undefined) {
      throw new EngineOutputError(file, `row ${k + 1}`, `${name.replaceAll('\t', ' ')} is not a direction and strategy of the run`);
    }
    list.push(r);
  });
  return lanes;
}

/** Each ok routes row with its legs row, matched in order; a row that is not its is refused. */
function legsByRow(routes: readonly Row[], legsCsv: string, unfinished: boolean): Map<Row, Row> {
  const file = 'legs CSV';
  const legs = parseCsv(legsCsv, LEGS_COLUMNS, file);
  const out = new Map<Row, Row>();
  let n = 0;
  routes.forEach((r) => {
    if (r.status !== 'ok') return;
    const leg = legs[n++];
    const what = `${r.utc ?? ''} ${r.from ?? ''} -> ${r.to ?? ''} ${r.strategy ?? ''}`;
    if (leg === undefined) throw new EngineOutputError(file, '', `has no row for ${what}`);
    for (const key of ['utc', 'from', 'to', 'model', 'strategy']) {
      if (leg[key] !== r[key]) throw new EngineOutputError(file, `row ${n}`, `is not that of ${what}`);
    }
    out.set(r, leg);
  });
  // While the run goes on, the legs may be a few steps ahead of the routes.
  if (!unfinished && legs.length !== n) throw new EngineOutputError(file, '', `has ${legs.length} rows, expected ${n}`);
  return out;
}

/** The route story's directions of one run (story-route.json "directions"), legs included. */
export function directionsFromCsv(output: EngineOutput, shape: RunShape, lookups: Lookups): Direction[] {
  const routes = parseCsv(output.routesCsv, ROUTES_COLUMNS, 'routes CSV');
  const lanes = byLane(routes, shape, 'routes CSV');
  const legs = legsByRow(routes, output.legsCsv, false);
  const drops = byLane(parseCsv(output.dropsCsv, DROPS_COLUMNS, 'drops CSV'), shape, 'drops CSV');
  const summary = readSummary(output.summary);
  return directionsOf(lanes, legs, shape.duration_s + 1, shape, lookups, (key, where) => ({
    drops: (drops.get(key) ?? []).map((r, k) => {
      const at = `${where} drop ${k}`;
      return {
        start_s: secondsAfter(shape, r.start_utc as string, 'drops CSV', at),
        length_s: decimal(r.length_s as string, 'drops CSV', at, 'length_s'),
        cause: r.cause as string,
        element: dropElement(r, lookups, at),
      };
    }),
    summary: summaryOf(summary.get(key), where),
  }));
}

export interface PartialRun {
  directions: Direction[];
  /** The last second that is known in every direction and strategy. */
  knownUntil_s: number;
}

/**
 * The same directions while the run is still going, from the routes CSV of its first steps
 * (whole steps only) and their legs: the same intervals, delays and legs, cut at the last step known; no summary
 * yet. A connection's break is there with its start, length and cause but not what broke,
 * which only the drops CSV says, at the end of the run. A break that has not ended yet has no
 * length, so the run is cut before it; null if that leaves nothing to show.
 */
export function partialDirections(routesCsv: string, legsCsv: string, shape: RunShape, lookups: Lookups): PartialRun | null {
  const routes = parseCsv(routesCsv, ROUTES_COLUMNS, 'routes CSV');
  const lanes = byLane(routes, shape, 'routes CSV');
  const legs = legsByRow(routes, legsCsv, true);
  let steps = shape.duration_s + 1;
  for (const rows of lanes.values()) {
    let known = rows.length;
    // Every step is there: no break goes on after the last.
    if (known <= shape.duration_s) while (known > 0 && rows[known - 1]?.status === 'drop') known--;
    steps = Math.min(steps, known);
  }
  // Cutting one lane may leave another in the middle of a break: cut before that too.
  for (let cut = true; cut; ) {
    cut = false;
    for (const rows of lanes.values()) {
      while (steps > 0 && steps < rows.length && rows[steps - 1]?.status === 'drop' && rows[steps]?.status === 'drop') {
        steps--;
        cut = true;
      }
    }
  }
  if (steps < 1) return null;
  const known = new Map([...lanes].map(([key, rows]) => [key, rows.slice(0, steps)]));
  const directions = directionsOf(known, legs, steps, shape, lookups, (key) => ({ drops: dropsOf(known.get(key) ?? []), summary: null }));
  return { directions, knownUntil_s: steps - 1 };
}

/** The breaks the rows of one lane show: each run of steps without a route, at a 1 s step. */
function dropsOf(rows: readonly Row[]): Drop[] {
  const drops: Drop[] = [];
  rows.forEach((r, k) => {
    if (r.status !== 'drop') return;
    if (k > 0 && rows[k - 1]?.status === 'drop') (drops[drops.length - 1] as Drop).length_s++;
    else drops.push({ start_s: k, length_s: 1, cause: r.drop_cause as string, element: null });
  });
  return drops;
}

function secondsAfter(shape: RunShape, text: string, file: string, where: string): number {
  const start = utcSeconds(shape.start_utc);
  if (start === null) throw new EngineOutputError('run', '', `start ${shape.start_utc} is not a time`);
  const t = utcSeconds(text);
  if (t === null) throw new EngineOutputError(file, where, `time "${text}" is not YYYY-MM-DDTHH:MM:SS`);
  return t - start;
}

/** The legs of the rows of one lane, one entry per row, null without a route. */
function legSeries(rows: readonly Row[], legs: ReadonlyMap<Row, Row>, where: string): LegSeries {
  const file = 'legs CSV';
  const series = (column: string): (number | null)[] =>
    rows.map((r, k) => {
      const leg = legs.get(r);
      return leg === undefined ? null : decimal(leg[column] as string, file, `${where} step ${k}`, column);
    });
  const path = {} as Record<(typeof PATH_LEGS)[number], (number | null)[]>;
  for (const column of PATH_LEGS) path[column] = series(column);
  // The best case has no cables: those columns are empty in every row.
  const bestCase = rows[0]?.model === 'best-case';
  const cables = {} as Record<(typeof CABLE_LEGS)[number], (number | null)[] | null>;
  for (const column of CABLE_LEGS) {
    if (bestCase && rows.some((r) => (legs.get(r)?.[column] ?? '') !== '')) throw new EngineOutputError(file, where, `${column} is not empty in the best case`);
    cables[column] = bestCase ? null : series(column);
  }
  return { ...path, ...cables };
}

/** The straight line of a direction, the same in every row; null while no route is known. */
function straightOf(rows: readonly Row[], legs: ReadonlyMap<Row, Row>, where: string): Straight | null {
  const row = rows.find((r) => legs.has(r));
  const leg = row === undefined ? undefined : legs.get(row);
  if (leg === undefined) return null;
  const value = (column: string): number => decimal(leg[column] as string, 'legs CSV', where, column);
  return { km: value('straight_km'), light_ms: value('straight_light_ms'), cable_ms: value('straight_cable_ms') };
}

/** The sender's home PoP, the same in every row of the direction; null in the best case. */
function exitOf(rows: readonly Row[], lookups: Lookups, where: string): number | null {
  const code = rows[0]?.home_pop ?? '';
  if (rows.some((r) => r.home_pop !== code)) throw new EngineOutputError('routes CSV', where, 'has several home PoPs');
  return code === '' ? null : lookup(lookups.pop(code), 'routes CSV', where, `PoP ${code}`);
}

/** The directions from the rows of `steps` steps per lane; `rest` gives a lane's other parts. */
function directionsOf(
  lanes: ReadonlyMap<string, readonly Row[]>,
  legs: ReadonlyMap<Row, Row>,
  steps: number,
  shape: RunShape,
  lookups: Lookups,
  rest: (key: string, where: string) => Pick<StrategyRun, 'drops' | 'summary'>,
): Direction[] {
  return shape.directions.map(([from, to]) => {
    const strategies: Record<string, StrategyRun> = {};
    for (const s of shape.strategies) {
      const where = `${from} -> ${to} ${s}`;
      const key = laneKey(from, to, s);
      const rows = lanes.get(key) ?? [];
      if (rows.length !== steps) {
        throw new EngineOutputError('routes CSV', where, `${rows.length} rows, expected ${steps}`);
      }
      const delay_ms: (number | null)[] = [];
      const intervals: RouteInterval[] = [];
      rows.forEach((r, k) => {
        const at = `${where} step ${k}`;
        if (secondsAfter(shape, r.utc as string, 'routes CSV', at) !== k) {
          throw new EngineOutputError('routes CSV', at, `is at ${r.utc ?? ''}, not ${k} s after the start`);
        }
        if (r.status === 'drop') {
          delay_ms.push(null);
          return;
        }
        if (r.status !== 'ok') throw new EngineOutputError('routes CSV', at, `status "${r.status ?? ''}" is not ok or drop`);
        delay_ms.push(decimal(r.one_way_ms as string, 'routes CSV', at, 'one_way_ms'));
        const norads = (r.route as string).split(' ');
        const route = norads.map((n) =>
          lookup(lookups.satellite(whole(n, 'routes CSV', at, 'satellite')), 'routes CSV', at, `satellite ${n}`),
        );
        const g = r.gateway as string;
        const gateway = g === '' ? null : lookup(lookups.gateway(g), 'routes CSV', at, `gateway ${g}`);
        const last = intervals[intervals.length - 1];
        if (last !== undefined && last.last_s === k - 1 && sameRoute(last.route, route) && last.gateway === gateway) {
          last.last_s = k;
        } else {
          intervals.push({ first_s: k, last_s: k, route, gateway });
        }
      });
      strategies[s] = { intervals, delay_ms, legs: legSeries(rows, legs, where), ...rest(key, where) };
    }
    const all = shape.strategies.flatMap((s) => lanes.get(laneKey(from, to, s)) ?? []);
    const way = `${from} -> ${to}`;
    return {
      from: lookup(lookups.city(from), 'routes CSV', '', `city ${from}`),
      to: lookup(lookups.city(to), 'routes CSV', '', `city ${to}`),
      straight: straightOf(all, legs, way),
      exit: exitOf(all, lookups, way),
      strategies,
    };
  });
}
