// Tour: why does the path keep changing? New York to London, dish to dish, under four rules
// for when to change it (docs/phase-7-redesign.md 3.3): the saved run of the full page "A
// connection over time".

import { formatCount, formatMany, formatSpan, formatTimes } from '../format';
import { above, beside } from '../globe/look';
import { pointScenePosition } from '../globe/paths';
import type { Pen } from '../scene/scene';
import { parseDirectionFile, parseRouteIndex, type Direction, type RouteIndex, type RouteSummary, type StrategyRun } from '../stories/route/data';
import { stateAt } from '../stories/route/state';
import { summaryTable } from '../stories/route/table';
import { say, word } from '../ui/definitions';
import { fullPage, section } from '../ui/drawer';
import { BROKEN, CALM, HOT, place, satelliteMarks } from '../tour/draw';
import type { OpenTour, Step, Tour, TourContext } from '../tour/step';

const [FASTEST, KEEP, STAY, SAVE] = ['lowest-delay', 'keep-until-broken', 'longest-lived', 'threshold:2ms'] as const;
const RULES = [FASTEST, KEEP, SAVE, STAY] as const;
export type Rule = (typeof RULES)[number];

/** The rules' names on this tour. */
export const RULE_NAMES: Record<Rule, string> = {
  [FASTEST]: 'Always the fastest',
  [KEEP]: 'Keep until it breaks',
  [SAVE]: 'Only to save 2 ms',
  [STAY]: 'Satellites that stay',
};

export function changingWords(s: Record<Rule, RouteSummary>, duration_s: number, round_s: number): Pick<Step, 'title' | 'text'>[] {
  const same = formatSpan(duration_s);
  const n = (v: number): string => formatCount(v);
  const ms = (v: number | null): string => String(Math.round(v ?? 0));
  return [
    {
      title: 'Why can’t the path stay the same?',
      text: say`The satellites never stand still: each one circles the Earth in about an hour and a half. The one above New York now is out of reach a few minutes later, and the path has to move to another.`,
    },
    {
      title: 'Who decides when to change?',
      text: say`The ${word('centre', 'control centre')} works the paths out again every ${round_s} seconds. Each time it can keep the old path or take a new one, so it needs a rule. Here are four, over the same ${same}.`,
    },
    {
      title: 'Rule 1: always the fastest',
      text: say`It changed the path ${formatTimes(s[FASTEST].changes)} by choice, and still the path was cut ${formatTimes(s[FASTEST].drop_events)}. The fastest path likes satellites low in the sky, far along the way, and those are the first to drop out of reach.`,
    },
    {
      title: 'Rules 2 and 3: change less often',
      text: say`Keep a path until it breaks: ${formatMany(s[KEEP].changes, 'change')}. Or change only to save more than 2 ${word('ms', 'ms')}: ${n(s[SAVE].changes)}. That is calmer for the traffic, but the path is still cut about as often, because nobody looks ahead.`,
    },
    {
      title: 'Rule 4: choose satellites that will stay',
      text: say`It picks the satellites that remain in reach the longest. The path was cut only ${formatTimes(s[STAY].drop_events)}. The price is a detour: usually ${ms(s[STAY].delay_median_ms)} ms instead of ${ms(s[FASTEST].delay_median_ms)}.`,
    },
    {
      title: 'Which rule is best?',
      text: say`The one that looks ahead loses far fewer messages; the others are faster while they work. The first page does a bit of both: the fastest path, but only over links that last until the next round. Time without a connection in the same ${same}:`,
    },
  ];
}

async function open({ data, placer }: TourContext): Promise<OpenTour> {
  const { manifest } = data.source;
  const index: RouteIndex = await data.source.json('story-route.json', (v, c) => parseRouteIndex(v, c, data.sites, manifest.settings.window_s));
  const entry = index.directions[0] as RouteIndex['directions'][number];
  const direction: Direction = await data.source.json(entry.file, (v, c) => parseDirectionFile(v, c, index, entry, manifest.satellites, data.sites));
  const run = (rule: Rule): StrategyRun => direction.strategies[rule] as StrategyRun;
  const summaries = Object.fromEntries(RULES.map((r) => [r, run(r).summary])) as Record<Rule, RouteSummary>;
  const [from, to] = [direction.from, direction.to].map((i) => data.sites[i] as { name: string; lat_deg: number; lon_deg: number }) as [
    { name: string; lat_deg: number; lon_deg: number },
    { name: string; lat_deg: number; lon_deg: number },
  ];
  const [a, b] = [pointScenePosition(from), pointScenePosition(to)];
  const { duration_s, replan_s } = index.settings;
  const start = index.run_start_s;

  /** One rule's path now; `label`: its name beside its middle satellite. */
  const paintRule = (pen: Pen, rule: Rule, t: number, hot: boolean, label: string | null): void => {
    const state = stateAt(run(rule), t);
    const iv = state.kind === 'route' ? state.interval : state.kind === 'drop' ? state.broken : null;
    if (iv === null) return;
    const space = placer.points(iv.route.map((sat) => ({ kind: 'sat', sat })));
    const points = [...a, ...space, ...b];
    pen.line(`${rule}/${iv.first_s}/${state.kind}`, points, state.kind !== 'route' ? BROKEN : hot ? HOT : CALM);
    if (state.kind !== 'route') return;
    if (hot) {
      satelliteMarks(pen, space);
      pen.messages([{ points, ms: state.delay_ms ?? 0 }]);
    }
    const middle = 3 * Math.floor(iv.route.length / 2);
    if (label !== null) pen.label(space.slice(middle, middle + 3), label, !hot);
  };
  const ends = (pen: Pen): void => {
    place(pen, a, from.name);
    place(pen, b, to.name);
  };
  const minutes = (t: number): string => `${Math.floor(t / 60)} min ${String(Math.floor(t % 60)).padStart(2, '0')} s`;
  const now =
    (rule: Rule) =>
    (t: number): { state: string; clock: string } => {
      const state = stateAt(run(rule), t - start);
      return {
        state: state.kind === 'route' ? `Arriving in ${Math.round(state.delay_ms ?? 0)} ms` : 'No connection until the next round',
        clock: `${minutes(t - start)} into the ${formatSpan(duration_s)}`,
      };
    };
  const span = (seconds: number, speed: number): Step['time'] => ({ from_s: start, to_s: start + Math.min(seconds, duration_s), speed });
  const first = run(FASTEST).intervals[0]?.route[0] ?? 0;
  const wide = above([from, to]);
  const views: Omit<Step, 'title' | 'text'>[] = [
    {
      look: beside(from, 1.1),
      time: span(240, 20),
      now: now(FASTEST),
      paint: (pen, t) => {
        paintRule(pen, FASTEST, t - start, true, null);
        const p = placer.node({ kind: 'sat', sat: first });
        if (p !== null) {
          pen.mark(p, 'ring', '#ffffff', 22);
          pen.label(p, t - start < 1 ? 'In use now' : 'In use at the start', true);
        }
        ends(pen);
      },
    },
    {
      look: wide,
      time: span(4 * replan_s, 5),
      now: (t) => ({ state: `Next round in ${Math.ceil(replan_s - ((t - start) % replan_s))} s`, clock: `${minutes(t - start)} into the ${formatSpan(duration_s)}` }),
      paint: (pen, t) => {
        paintRule(pen, FASTEST, t - start, true, null);
        ends(pen);
      },
    },
    {
      look: wide,
      time: span(600, 25),
      now: now(FASTEST),
      paint: (pen, t) => {
        paintRule(pen, FASTEST, t - start, true, null);
        ends(pen);
      },
    },
    {
      look: wide,
      time: span(600, 25),
      now: now(KEEP),
      paint: (pen, t) => {
        paintRule(pen, FASTEST, t - start, false, null);
        paintRule(pen, KEEP, t - start, true, RULE_NAMES[KEEP]);
        ends(pen);
      },
    },
    {
      look: wide,
      time: span(600, 25),
      now: now(STAY),
      paint: (pen, t) => {
        paintRule(pen, FASTEST, t - start, false, RULE_NAMES[FASTEST]);
        paintRule(pen, STAY, t - start, true, RULE_NAMES[STAY]);
        ends(pen);
      },
    },
    {
      look: wide,
      time: span(600, 25),
      bars: RULES.map((r) => ({ name: RULE_NAMES[r], value: summaries[r].no_route_total_s, text: `${formatCount(Math.round(summaries[r].no_route_total_s))} s` })),
      paint: (pen, t) => {
        paintRule(pen, STAY, t - start, true, null);
        ends(pen);
      },
    },
  ];
  const steps = changingWords(summaries, duration_s, replan_s).map((w, i) => ({ ...w, ...(views[i] as (typeof views)[number]) }));
  return {
    steps: () => steps,
    data: {
      title: `Four rules, the same ${formatSpan(duration_s)}`,
      build: (body) => {
        const host = document.createElement('div');
        host.className = 'drawer-table';
        host.append(summaryTable(RULES, RULE_NAMES, direction));
        body.append(
          host,
          section('How to read this', 'A switch is a change from one path to another with no gap between them. A break is a moment when the path stopped working before the next round.'),
          section('Settings', `${from.name} to ${to.name}, from dish to dish. Paths are chosen every ${replan_s} seconds. Here the control centre looks only at the moment it chooses, so a path can fail before the next round.`),
          section('What we had to assume', 'Whoever chooses the paths knows exactly where each satellite is. Which rule Starlink uses is not public.'),
          fullPage('route', 'The full page: six pairs of cities, second by second'),
        );
        return undefined;
      },
    },
  };
}

export const changingTour: Tour = {
  id: 'changing-path',
  title: 'Why does the path keep changing?',
  summary: 'The satellites never stand still. Compare four rules for when to switch.',
  open,
};
