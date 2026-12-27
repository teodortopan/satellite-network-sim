import { expect, test } from 'vitest';
import type { PathPlacer } from '../globe/paths';
import type { Direction, LegSeries } from '../stories/route/data';
import { drawParts, pathAt } from './path';

/** One route of `route`, for three steps; the parts at step s are the numbers below plus s / 10. */
function direction(route: number[], cables: { to: number; from: number } | null, legs = true): Direction {
  const at = (v: number): number[] => [0, 1, 2].map((s) => v + s / 10);
  const km = (v: number | undefined): number[] | null => (v === undefined ? null : at(v));
  const series: LegSeries = {
    up_km: at(900),
    up_ms: at(3),
    lasers_km: at(route.length > 1 ? 5000 : 0),
    lasers_ms: at(route.length > 1 ? 16 : 0),
    down_km: at(800),
    down_ms: at(2.5),
    cable_to_exit_km: km(cables?.to),
    cable_to_exit_ms: km(cables?.to),
    cable_from_exit_km: km(cables?.from),
    cable_from_exit_ms: km(cables?.from),
    first_height_km: at(470),
    last_height_km: at(480),
  };
  return {
    from: 0,
    to: 1,
    straight: null,
    exit: cables === null ? null : 3,
    strategies: {
      'lowest-delay': {
        intervals: [{ first_s: 0, last_s: 2, route, gateway: cables === null ? null : 2 }],
        delay_ms: at(20),
        legs: legs ? series : null,
        drops: [],
        summary: null,
      },
    },
  };
}

test('a path from dish to dish has three parts, with the numbers of the clock’s second', () => {
  const path = pathAt(direction([5, 6], null), 1.4);
  expect(path?.parts?.map((p) => [p.name, p.km, p.ms])).toEqual([
    ['Up', 900.1, 3.1],
    ['Satellite to satellite', 5000.1, 16.1],
    ['Down', 800.1, 2.6],
  ]);
  expect(path?.heights_km).toEqual({ first: 470.1, last: 480.1 });
  expect(path?.onward).toBeNull();
});

test('one satellite: nothing goes from satellite to satellite', () => {
  expect(pathAt(direction([5], null), 0)?.parts?.map((p) => p.kind)).toEqual(['up', 'down']);
});

test('a customer’s path ends in a cable, both of its pieces together', () => {
  const path = pathAt(direction([5, 6], { to: 100, from: 400 }), 0);
  expect(path?.parts?.at(-1)).toEqual({ kind: 'cable', name: 'Cable', km: 500, ms: 500, cable: true });
  expect(path?.onward).toEqual({ km: 400, ms: 400 });
  // The ground station in the destination's own street: no cable to speak of.
  expect(pathAt(direction([5, 6], { to: 0.2, from: 0.3 }), 0)?.parts?.map((p) => p.kind)).toEqual(['up', 'lasers', 'down']);
});

test('while the numbers of the parts are not known the path is, and past the run there is none', () => {
  const path = pathAt(direction([5, 6], null, false), 0);
  expect(path?.route).toEqual([5, 6]);
  expect(path?.parts).toBeNull();
  expect(pathAt(direction([5, 6], null), 9)).toBeNull();
});

test('the lines of the parts join: dish, satellites, ground station, exit point, destination', () => {
  const placer = {
    points: (nodes: { sat: number }[]) => nodes.flatMap((n) => [n.sat, 0, 0]),
    site: () => [0, 1, 0],
  } as unknown as PathPlacer;
  const path = pathAt(direction([5, 6], { to: 100, from: 400 }), 0);
  if (path === null) throw new Error('no path');
  const parts = drawParts(path, placer, [1, 0, 0], [0, 0, 1], [0, 0.8, 0.6]);
  expect(parts.map((p) => [p.kind, p.ms])).toEqual([['up', 3], ['lasers', 16], ['down', 2.5], ['cable', 500]]);
  for (let i = 1; i < 3; i++) expect(parts[i]?.points.slice(0, 3)).toEqual(parts[i - 1]?.points.slice(-3));
  const cable = parts[3]?.points as number[];
  [0, 1, 0].forEach((v, i) => expect(cable[i]).toBeCloseTo(v, 1));
  [0, 0, 1].forEach((v, i) => expect(cable.at(i - 3)).toBeCloseTo(v, 1));
});
