// One direction's path at one second, in its parts: up to the first satellite, from satellite to
// satellite, down, and in the realistic model by cable to the exit point and on to the
// destination. The lengths and times are the engine's; the page only gives them names and draws
// the lines.

import { SITE_RADIUS, type PathPlacer } from '../globe/paths';
import { surfaceArc } from '../globe/layers';
import type { Direction, LegSeries } from '../stories/route/data';
import { stateAt } from '../stories/route/state';
import type { TripPart } from '../ui/trip-bar';
import { HEADLINE_RULE } from './state';

export type PartKind = 'up' | 'lasers' | 'down' | 'cable';

export interface PathPart extends TripPart {
  kind: PartKind;
  km: number;
}

export interface PathNow {
  /** The satellites, as indices. */
  route: readonly number[];
  /** The ground station the path comes down to (a site), in the realistic model. */
  gateway: number | null;
  /** Null while the engine's lengths and times are not known yet. */
  parts: PathPart[] | null;
  /** The cable from the exit point to the destination alone, when there is one. */
  onward: { km: number; ms: number } | null;
  /** The heights of the first and the last satellite. */
  heights_km: { first: number; last: number } | null;
  delay_ms: number;
}

const NAMES: Record<PartKind, string> = { up: 'Up', lasers: 'Satellite to satellite', down: 'Down', cable: 'Cable' };

/** A cable shorter than this is the ground station's own street: not a part of the trip. */
const NO_CABLE_KM = 1;

/** The path at second `t` of the run, or null when there is none. */
export function pathAt(direction: Direction, t: number, rule = HEADLINE_RULE): PathNow | null {
  const run = direction.strategies[rule];
  if (run === undefined) return null;
  const state = stateAt(run, t);
  if (state.kind !== 'route' || state.delay_ms === null) return null;
  const { route, gateway } = state.interval;
  const legs = run.legs;
  const path: PathNow = { route, gateway, parts: null, onward: null, heights_km: null, delay_ms: state.delay_ms };
  if (legs === null) return path;
  const at = (key: keyof LegSeries): number => legs[key]?.[state.step] ?? 0;
  const part = (kind: PartKind, km: number, ms: number): PathPart => ({ kind, name: NAMES[kind], km, ms, ...(kind === 'cable' ? { cable: true } : {}) });
  path.parts = [part('up', at('up_km'), at('up_ms'))];
  if (route.length > 1) path.parts.push(part('lasers', at('lasers_km'), at('lasers_ms')));
  path.parts.push(part('down', at('down_km'), at('down_ms')));
  const cable_km = at('cable_to_exit_km') + at('cable_from_exit_km');
  if (cable_km > NO_CABLE_KM) {
    path.parts.push(part('cable', cable_km, at('cable_to_exit_ms') + at('cable_from_exit_ms')));
    path.onward = { km: at('cable_from_exit_km'), ms: at('cable_from_exit_ms') };
  }
  path.heights_km = { first: at('first_height_km'), last: at('last_height_km') };
  return path;
}

/** A line of the path and how long it takes, in the order of the parts. */
export interface DrawnPart {
  kind: PartKind;
  points: number[];
  ms: number;
}

/**
 * The parts as lines on the globe, from one place to the other. `exit` is where the exit point
 * is, in the realistic model. Without the engine's times yet, each line's time is its length:
 * only for the speed of the dots.
 */
export function drawParts(path: PathNow, placer: PathPlacer, from: readonly number[], to: readonly number[], exit: readonly number[] | null): DrawnPart[] {
  const space = placer.points(path.route.map((sat) => ({ kind: 'sat', sat })));
  if (space.length < 3) return [];
  const station = path.gateway === null ? to : placer.site(path.gateway);
  const out: DrawnPart[] = [{ kind: 'up', points: [...from, ...space.slice(0, 3)], ms: 0 }];
  if (space.length > 3) out.push({ kind: 'lasers', points: space, ms: 0 });
  out.push({ kind: 'down', points: [...space.slice(-3), ...station], ms: 0 });
  if (path.gateway !== null && (path.parts === null || path.parts.some((p) => p.kind === 'cable'))) {
    const stops = exit === null ? [station, to] : [station, exit, to];
    const cable: number[] = [];
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [stops[i - 1] as readonly number[], stops[i] as readonly number[]];
      if (Math.hypot(...a.map((v, k) => v - (b[k] ?? 0))) > 1e-4) cable.push(...surfaceArc(a, b, SITE_RADIUS));
    }
    if (cable.length > 0) out.push({ kind: 'cable', points: cable, ms: 0 });
  }
  for (const p of out) p.ms = path.parts?.find((q) => q.kind === p.kind)?.ms ?? lengthOf(p.points);
  return out;
}

function lengthOf(points: readonly number[]): number {
  let sum = 0;
  for (let i = 3; i < points.length; i += 3) sum += Math.hypot(...[0, 1, 2].map((k) => (points[i + k] ?? 0) - (points[i + k - 3] ?? 0)));
  // About the milliseconds light takes over that many Earth radii.
  return sum * 21;
}
