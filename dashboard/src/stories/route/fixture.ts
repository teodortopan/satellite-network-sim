// A hand-made route story for the unit tests: 4 satellites, 3 sites, a run of 20 s (21 steps)
// with one strategy: a route over steps 0 to 4, a change at 5, a drop over 10 to 14, a route
// again from 15 to the end. Best case, with legs; customerJson is the same run through a gateway
// and an exit.

import type { Site } from '../../data/common';

export const SITES: Site[] = [
  { name: 'From', kind: 'city', lat_deg: 40.7, lon_deg: -74 },
  { name: 'To', kind: 'city', lat_deg: 51.5, lon_deg: -0.1 },
  { name: 'Gateway', kind: 'gateway', lat_deg: 50, lon_deg: 8 },
  { name: 'lhr', kind: 'pop', lat_deg: 51.5, lon_deg: 0 },
];

/** A value per step, null over the drop. */
const steps = (at: (step: number) => number): (number | null)[] => Array.from({ length: 21 }, (_, i) => (i >= 10 && i < 15 ? null : at(i)));

export function legsJson(): Record<string, unknown> {
  return {
    up_km: steps((i) => 600 + i),
    up_ms: steps(() => 2),
    lasers_km: steps(() => 4800),
    lasers_ms: steps((i) => 15.5 + i / 10),
    down_km: steps(() => 750),
    down_ms: steps(() => 2.5),
    cable_to_exit_km: null,
    cable_to_exit_ms: null,
    cable_from_exit_km: null,
    cable_from_exit_ms: null,
    first_height_km: steps(() => 480),
    last_height_km: steps(() => 475),
  };
}

export function customerJson(): Record<string, unknown> {
  const story = storyJson();
  (story.settings as Record<string, unknown>).model = 'realistic';
  const d = (story.directions as Record<string, unknown>[])[0] as Record<string, unknown>;
  d.exit = 3;
  const run = (d.strategies as Record<string, Record<string, unknown>>)['lowest-delay'] as Record<string, unknown>;
  run.intervals = (run.intervals as unknown[][]).map((x) => [...x.slice(0, 3), 2]);
  run.legs = {
    ...legsJson(),
    cable_to_exit_km: steps(() => 650),
    cable_to_exit_ms: steps(() => 4.3),
    cable_from_exit_km: steps(() => 20),
    cable_from_exit_ms: steps(() => 0.1),
  };
  return story;
}

export function storyJson(): Record<string, unknown> {
  const delay = steps((i) => 20 + i / 10);
  return {
    sources: { routes: 'routing.routes.csv', drops: 'routing.drops.csv', summary: 'routing.summary.txt' },
    settings: {
      model: 'best-case',
      pattern: 'three',
      replan_s: 15,
      planner: 'start',
      backup: 'on',
      step_s: 1,
      start_utc: '2026-11-18T21:30:30',
      duration_s: 20,
      strategies: ['lowest-delay'],
    },
    run_start_s: 0,
    directions: [
      {
        from: 0,
        to: 1,
        straight: { km: 5570, light_ms: 18.58, cable_ms: 36.79 },
        exit: null,
        strategies: {
          'lowest-delay': {
            intervals: [
              [0, 4, [0, 1], null],
              [5, 9, [1, 2], null],
              [15, 20, [2, 3], null],
            ],
            delay_ms: delay,
            legs: legsJson(),
            drops: [[10, 5, 'ground_link_lost', ['satellite', 2]]],
            summary: {
              ok_steps: 16,
              steps: 21,
              delay_median_ms: 20.9,
              bad_changes: 1,
              increases: 0,
              breaks: 1,
              recoveries: 1,
              drop_events: 1,
              no_route_s: { ground_link_lost: 5 },
              changes: 1,
              no_route_total_s: 5,
            },
          },
        },
      },
    ],
  };
}
