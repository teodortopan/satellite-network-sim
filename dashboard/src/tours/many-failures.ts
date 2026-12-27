// Tour: what if many satellites fail? Four saved moments with more and more satellites gone
// (docs/phase-7-redesign.md 3.5), and the averages of many such runs: the data of the full
// page "When many satellites fail".

import { formatCount } from '../format';
import { above } from '../globe/look';
import type { Pen } from '../scene/scene';
import { cellOf, parseResilienceStory, type ResilienceStory, type Step as Moment } from '../stories/resilience/data';
import { pickLinks } from '../stories/resilience/state';
import { say, word } from '../ui/definitions';
import { fullPage, section, table } from '../ui/drawer';
import { HOT, place, satelliteMarks } from '../tour/draw';
import type { OpenTour, Step, Tour, TourContext } from '../tour/step';

/** The averages of many runs with one kind of failure and one share of it. */
export interface Average {
  runs: number;
  /** Share of the connections that still work, 0 to 1. */
  reach: number;
  /** How much slower the usual connection that still works is. */
  extra_ms: number;
}

/** Null if the summary has no such row. */
export function average(story: ResilienceStory, scenario: string, share: number): Average | null {
  const t = story.charts.recovery_summary;
  const want = { group: scenario, scenario, pattern: 'three', share, repoint: 'off' };
  const row = t.rows.find((r) => Object.entries(want).every(([k, v]) => cellOf(t, r, k) === v));
  if (row === undefined) return null;
  const n = (k: string): number => Number(cellOf(t, row, k));
  return { runs: n('runs'), reach: n('reach_reference_mean'), extra_ms: n('extra_median_ms_mean') };
}

export interface FailingFacts {
  /** Satellites gone in the four moments: 1 in 100, 1 in 10, 3 in 10, and 3 in 10 aimed. */
  gone: readonly number[];
  /** New York to London in the first moment, before and after. */
  first_ms: number;
  tenth: Average;
  thirds: Average;
  lasers: Average;
  aimed: Average;
}

/** Whole percents, but never 100% while something is missing. */
export const percent = (share: number): string => (share < 1 && share > 0.99 ? 'more than 99%' : `${Math.round(share * 100)}%`);

export function failingWords(f: FailingFacts): Pick<Step, 'title' | 'text'>[] {
  const all = f.tenth.reach === 1;
  return [
    {
      title: 'Can it lose 1 satellite in 100?',
      text: say`Easily. The crosses are ${formatCount(f.gone[0] ?? 0)} satellites that stopped, picked at random. The ${word('centre', 'control centre')} has already chosen new paths, and New York to London still takes ${Math.round(f.first_ms)} ${word('ms', 'ms')}.`,
    },
    {
      title: 'And 1 in 10?',
      text: all
        ? say`That is ${formatCount(f.gone[1] ?? 0)} satellites. In all ${f.tenth.runs} runs like this one, every pair of cities could still talk.`
        : say`That is ${formatCount(f.gone[1] ?? 0)} satellites. In ${f.tenth.runs} runs like this one, ${percent(f.tenth.reach)} of the pairs of cities could still talk.`,
    },
    {
      title: 'Why does it hardly matter?',
      text: say`Because there are so many ways round. When one satellite is gone, another is close by, and the detour is short. The grey lines are the ${word('laser', 'laser')} links that still work.`,
    },
    {
      title: 'What about 3 in 10?',
      text: say`Now ${formatCount(f.gone[2] ?? 0)} are gone, and holes open. ${percent(f.thirds.reach)} of the connections still work, and the usual one is about ${Math.round(f.thirds.extra_ms)} ms slower.`,
    },
    {
      title: 'What if someone picks the targets?',
      text: say`The same number, but the busiest satellites first: the ones most paths go through. Now only ${percent(f.aimed.reach)} of the connections are left, and the usual one is ${Math.round(f.aimed.extra_ms)} ms slower.`,
    },
    {
      title: 'So what does it depend on?',
      text: say`Less on how many fail than on which. Connections left after losing 3 in 10:`,
    },
  ];
}

const bar = (name: string, reach: number): { name: string; value: number; text: string } => ({ name, value: reach, text: `${(reach * 100).toFixed(1)}%` });

async function open({ data, placer, links }: TourContext): Promise<OpenTour> {
  const { manifest } = data.source;
  const lasers = await links('three');
  const planned = (pattern: string): number => (pattern === lasers.pattern ? lasers.pairs.length / 2 : Number.POSITIVE_INFINITY);
  const story = await data.source.json('story-resilience.json', (v, c) => parseResilienceStory(v, c, manifest.satellites, data.sites, manifest.settings.window_s, planned));
  const moment = (scenario: string, share: number): Moment => {
    const found = story.steps.find((s) => s.scenario === scenario && s.share === share);
    if (found === undefined) throw new Error(`story-resilience.json has no moment "${scenario}" with a share of ${share}`);
    return found;
  };
  const mean = (scenario: string, share: number): Average => {
    const found = average(story, scenario, share);
    if (found === null) throw new Error(`story-resilience.json has no averages for "${scenario}" with a share of ${share}`);
    return found;
  };
  const moments = [moment('random-satellites', 0.01), moment('random-satellites', 0.1), moment('random-satellites', 0.3), moment('attack', 0.3)] as const;
  const [first, tenth, thirds, aimed] = moments;
  const facts: FailingFacts = {
    gone: moments.map((m) => m.failed_satellites.length),
    first_ms: first.routes[0]?.reference.one_way_ms ?? 0,
    tenth: mean('random-satellites', 0.1),
    thirds: mean('random-satellites', 0.3),
    lasers: mean('random-lasers', 0.3),
    aimed: mean('attack', 0.3),
  };
  const main = first.routes[0] as Moment['routes'][number];
  const name = (i: number): string => data.sites[i]?.name ?? '';

  /** One moment: the crosses, the links that still work, and the path from New York to London. */
  const view = (m: Moment, look: Step['look'], opacity: number): Omit<Step, 'title' | 'text'> => {
    const dead = new Set(m.failed_satellites);
    const working = pickLinks(lasers.pairs, m.planned_links_not_failed);
    const small = m.failed_satellites.length > 1000 ? 5 : 8;
    const now = m.routes.find((r) => r.from === main.from && r.to === main.to)?.reference;
    return {
      look,
      time: { from_s: m.t_s, to_s: m.t_s, speed: 1 },
      enter: (s) => {
        s.satellites((sat) => (dead.has(sat) ? { color: '#ffffff', size: small, shape: 'cross' } : { color: '#707070', size: 2.2 }));
        s.links(working, opacity);
      },
      now: () => ({
        state: now?.state === 'delivered' && now.one_way_ms !== null ? `Arriving in ${Math.round(now.one_way_ms)} ms` : 'No path left',
        clock: `${name(main.from)} to ${name(main.to)}`,
      }),
      paint: (pen: Pen) => {
        const [a, b] = [placer.site(main.from), placer.site(main.to)];
        if (now?.state === 'delivered') {
          const space = placer.points(now.route.map((sat) => ({ kind: 'sat', sat })));
          const points = [...a, ...space, ...b];
          pen.line(m.name, points, HOT);
          satelliteMarks(pen, space);
          pen.messages([{ points, ms: now.one_way_ms ?? 0 }]);
        }
        place(pen, a, name(main.from));
        place(pen, b, name(main.to));
      },
    };
  };
  const [from, to] = [main.from, main.to].map((i) => data.sites[i] as { lat_deg: number; lon_deg: number }) as [{ lat_deg: number; lon_deg: number }, { lat_deg: number; lon_deg: number }];
  const wide = above([from, to]);
  const near = above([from, to], 2.7);
  const last = view(aimed, wide, 0.1);
  delete last.now;
  const views: Omit<Step, 'title' | 'text'>[] = [
    view(first, wide, 0.07),
    view(tenth, wide, 0.07),
    view(tenth, near, 0.3),
    view(thirds, near, 0.3),
    view(aimed, wide, 0.1),
    { ...last, bars: [bar('Lasers at random', facts.lasers.reach), bar('Satellites at random', facts.thirds.reach), bar('The busiest satellites', facts.aimed.reach)] },
  ];
  const steps = failingWords(facts).map((w, i) => ({ ...w, ...(views[i] as (typeof views)[number]) }));
  const rows = [
    ['1 in 10 satellites at random', facts.tenth],
    ['3 in 10 satellites at random', facts.thirds],
    ['3 in 10 lasers at random', facts.lasers],
    ['The busiest 3 in 10 satellites', facts.aimed],
  ] as const;
  return {
    steps: () => steps,
    data: {
      title: 'Many failures in numbers',
      build: (body) => {
        body.append(
          table(
            ['Failed', 'Connections left', 'Usually slower by', 'Runs'],
            rows.map(([what, a]) => [what, `${(a.reach * 100).toFixed(1)}%`, `${a.extra_ms.toFixed(1)} ms`, String(a.runs)]),
          ),
          section(
            'How to read this',
            'These are averages of many runs, each with other satellites picked. The globe shows one of them.',
            'A connection counts as left if the control centre can still find a path between the two cities after it has planned again.',
          ),
          section(
            'What we had to assume',
            'All of them fail at the same moment, and none are replaced. Satellites keep aiming at the neighbours they had; the full page shows how much it helps if they may aim again.',
            'How many satellites Starlink could lose is not public. This is what the model says.',
          ),
          fullPage('resilience', 'The full page: every share from 1 in 1,000 to 3 in 10, and the three laser layouts'),
        );
        return undefined;
      },
    },
  };
}

export const failingTour: Tour = {
  id: 'many-failures',
  title: 'What if many satellites fail?',
  summary: 'Take away 1 in 100, then 1 in 10, then 3 in 10, and see what still works.',
  open,
};
