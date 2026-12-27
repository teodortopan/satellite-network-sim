// Tour: what happens when a satellite breaks? One break on the path from Reykjavik to
// Vladivostok, a home customer's message, and three ways to react (docs/phase-7-redesign.md
// 3.2): the saved run of the full page "When a satellite breaks", in slow motion.

import { townOf } from '../data/common';
import { formatCount } from '../format';
import { above, type Look } from '../globe/look';
import type { PathNode } from '../globe/paths';
import type { Pen, Scene } from '../scene/scene';
import { MODES, parseFailureStory, type Mode, type Scenario } from '../stories/failure/data';
import { drawnPath, intervalAt } from '../stories/failure/state';
import { say, word } from '../ui/definitions';
import { fullPage, section, table } from '../ui/drawer';
import { broken, HOT, LOST, place, satelliteMarks } from '../tour/draw';
import type { OpenTour, Step, Tour, TourContext } from '../tour/step';

const LOSING = 'Messages are being lost';
export const WAYS: Record<Mode, string> = { planner: 'Control centre', 'local-repair': 'Spare path', flooding: 'Tell everyone' };

/** What the words of the tour say about the run, taken from its file. */
export interface BreakFacts {
  /** Where the spare path comes down. */
  spareTown: string;
  /** Travel times before the break and on the spare path. */
  before_ms: number;
  spare_ms: number;
  /** Seconds lost, per way. */
  lost_s: Record<Mode, number>;
  round_s: number;
}

export function breakFacts(scenario: Scenario, sites: TourContext['data']['sites'], round_s: number): BreakFacts {
  const t = scenario.failure_s;
  const before = intervalAt(scenario.lanes.baseline, t - 0.5);
  const spare = scenario.lanes['local-repair'].find((iv) => iv.start_s > t && iv.state === 'delivered');
  const lost = (m: Mode): number => scenario.measures[m].lost_s ?? 0;
  return {
    spareTown: townOf(sites[spare?.gateway ?? -1]),
    before_ms: before?.one_way_ms ?? 0,
    spare_ms: spare?.one_way_ms ?? 0,
    lost_s: { planner: lost('planner'), 'local-repair': lost('local-repair'), flooding: lost('flooding') },
    round_s,
  };
}

export function breakWords(f: BreakFacts): Pick<Step, 'title' | 'text'>[] {
  const ms = (v: number): string => String(Math.round(v));
  return [
    {
      title: 'Why does this message need two satellites?',
      text: say`Iceland has no ${word('ground', 'ground station')} in this simulation. So the first satellite passes the message by ${word('laser', 'laser')} to a second, which can see the station in London. From there a ${word('cable', 'cable')} takes it to Vladivostok, and that is most of the time.`,
    },
    {
      title: 'Why is everything lost at first?',
      text: say`The second satellite breaks. News takes time to travel, so the first one does not know yet. It keeps sending to a satellite that is no longer there.`,
    },
    {
      title: 'Who notices first?',
      text: say`Only its neighbours can: their lasers to it have gone silent. After a tenth of a second they call it broken. Now something has to choose a new path, and there are three ways to do that.`,
    },
    {
      title: 'Way 1: ask the control centre',
      text: say`One ${word('centre', 'control centre')} chooses every path, in rounds ${f.round_s} seconds apart. It heard the news almost at once, but had to wait ${Math.round(f.lost_s.planner)} seconds for its next round.`,
    },
    {
      title: 'Way 2: use a spare path',
      text: say`Every satellite already holds a ${word('spare', 'spare path')}, so the first one switches as soon as it notices. This path comes down in ${f.spareTown}. It is longer in space and on the ground, so messages take ${ms(f.spare_ms)} ${word('ms', 'ms')} instead of ${ms(f.before_ms)}.`,
    },
    {
      title: 'Way 3: tell everyone',
      text: say`Each satellite passes the news to its neighbours, then works out new paths alone. The news, shown as white dots, needs a quarter of a second to cross the whole network. Until it arrives, satellites disagree.`,
    },
    {
      title: 'Why did the spare path lose the least?',
      text: say`It waited for nobody. Seconds of lost messages in this one run:`,
    },
  ];
}

async function open({ data, placer, links }: TourContext): Promise<OpenTour> {
  const { manifest } = data.source;
  const story = await data.source.json('story-failure.json', (v, c) => parseFailureStory(v, c, manifest.satellites, data.sites, manifest.settings.window_s));
  const scenario = story.scenarios.find((s) => s.scenario === 'route-satellite');
  if (scenario === undefined) throw new Error('story-failure.json has no broken satellite on the path');
  const { settings } = story;
  const lasers = await links(typeof settings.pattern === 'string' ? settings.pattern : 'three');
  const start = scenario.run_start_s;
  const failure = start + scenario.failure_s;
  const dead = scenario.failed.satellites[0] as number;
  const site = (i: number): { name: string; lat_deg: number; lon_deg: number } => data.sites[i] ?? { name: '', lat_deg: 0, lon_deg: 0 };
  const [from, to] = [site(story.from), site(story.to)];
  const facts = breakFacts(scenario, data.sites, typeof settings.replan_s === 'number' ? settings.replan_s : 0);
  // The satellites that see their laser to the broken one go silent.
  const neighbours = scenario.facts.flatMap((f) => f.detectors.filter((d) => d.kind === 'satellite').map((d) => d.index));

  const paint =
    (mode: Mode, noticed = false) =>
    (pen: Pen, t: number): void => {
      const iv = intervalAt(scenario.lanes[mode], t - start);
      const after = t >= failure;
      const at = (node: PathNode): number[] | null => placer.node(node);
      const lost = at({ kind: 'sat', sat: dead });
      if (iv !== null) {
        const path = drawnPath(iv, story.from, story.to, scenario.home_pop);
        const ok = iv.state === 'delivered';
        const points = placer.points(path.space);
        // A walk that stops before the broken satellite was on its way there.
        if (!ok && iv.route.length < 2 && lost !== null) points.push(...lost);
        pen.line(`${mode}/${iv.start_s}`, points, ok ? HOT : LOST);
        satelliteMarks(pen, placer.points(path.space.filter((n) => n.kind === 'sat' && !(after && n.sat === dead))));
        // Where messages are lost they still leave Iceland: the dots run up to the break.
        const ground = placer.ground(path.ground);
        const { before } = scenario;
        pen.messages([
          { points, ms: before.legs.up_ms + before.legs.lasers_ms + before.legs.down_ms },
          ...(ok && ground.length > 0 ? [{ points: ground, ms: before.legs.cable_to_exit_ms + before.legs.cable_from_exit_ms }] : []),
        ]);
        if (ok && ground.length > 3) {
          pen.line(`${mode}/${iv.start_s}/ground`, ground, HOT);
          place(pen, placer.site(story.to), to.name);
          if (iv.gateway !== null) place(pen, placer.site(iv.gateway), `Ground station, ${townOf(data.sites[iv.gateway])}`);
          const middle = 3 * Math.floor(ground.length * 0.15);
          pen.label(ground.slice(middle, middle + 3), 'Cable');
        }
      }
      place(pen, placer.site(story.from), from.name, false);
      if (after && lost !== null) broken(pen, lost);
      if (noticed && t >= failure + 0.1) {
        for (const n of neighbours) {
          const p = at({ kind: 'sat', sat: n });
          if (p !== null) pen.mark(p, 'ring', '#ffffff', 20);
        }
      }
    };
  const now =
    (mode: Mode, slow: boolean) =>
    (t: number): { state: string; clock: string } => {
      const iv = intervalAt(scenario.lanes[mode], t - start);
      const d = t - failure;
      return {
        state: iv?.state === 'delivered' && iv.one_way_ms !== null ? `Arriving in ${Math.round(iv.one_way_ms)} ms` : LOSING,
        clock: d < 0 ? `${Math.ceil(-d)} s before the break` : `${d.toFixed(d < 1 ? 2 : 1)} s after the break${slow ? ', in slow motion' : ''}`,
      };
    };
  const span = (a: number, b: number, speed: number): Step['time'] => ({ from_s: failure + a, to_s: failure + b, speed });
  const near: Look = above([from, { lat_deg: 33, lon_deg: -8 }], 2.35);
  const quiet = (s: Scene): void => s.links(lasers.pairs, 0.14);
  const views: Omit<Step, 'title' | 'text'>[] = [
    {
      look: above([{ lat_deg: 66, lon_deg: 35 }]),
      time: span(-10, -0.1, 2),
      trip: { parts: partsOf(scenario.before.legs), active: [0, 1, 2, 3] },
      now: now('planner', false),
      paint: paint('planner'),
      enter: (s) => s.links(lasers.pairs, 0.07),
    },
    { look: near, time: span(-0.02, 0.09, 0.03), now: now('planner', true), paint: paint('planner'), enter: quiet },
    { look: near, time: span(0.05, 0.16, 0.03), now: now('planner', true), paint: paint('planner', true), enter: quiet },
    { look: near, time: span(0.1, facts.lost_s.planner + 2, 1.5), now: now('planner', false), paint: paint('planner'), enter: quiet },
    { look: near, time: span(-0.02, 0.2, 0.04), now: now('local-repair', true), paint: paint('local-repair'), enter: quiet },
    {
      look: above([{ lat_deg: 45, lon_deg: -15 }]),
      time: span(0.06, 0.24, 0.03),
      now: now('flooding', true),
      paint: paint('flooding'),
      enter: (s) => {
        s.links(lasers.pairs, 0.07);
        s.spread(scenario.flood.satellite_first_learn_s.map((v) => (v === null ? null : start + v)));
      },
    },
    {
      look: near,
      time: span(1, 7, 1),
      bars: (['local-repair', 'flooding', 'planner'] as const).map((m) => ({ name: WAYS[m], value: facts.lost_s[m], text: `${facts.lost_s[m].toFixed(1)} s` })),
      paint: paint('local-repair'),
      enter: quiet,
    },
  ];
  const steps = breakWords(facts).map((w, i) => ({ ...w, ...(views[i] as (typeof views)[number]) }));

  const seconds = (v: number | null): string => (v === null ? 'none' : v === 0 ? 'nothing' : `${v.toFixed(1)} s`);
  const { measures } = scenario;
  return {
    steps: () => steps,
    data: {
      title: 'The same break, handled three ways',
      build: (body) => {
        body.append(
          table(
            MODES.map((m) => WAYS[m]),
            [
              ['Messages lost', ...MODES.map((m) => seconds(measures[m].lost_s))],
              ['Until messages arrive again', ...MODES.map((m) => seconds(measures[m].restore_s))],
              ['Then, until the best path is in use', ...MODES.map((m) => seconds(measures[m].settle_s))],
              ['News messages sent', ...MODES.map((m) => formatCount(measures[m].messages))],
            ],
          ),
          section(
            'How to read this',
            'This is one run and one break: other runs give other numbers. The full page shows how 1,000 others went.',
            'Telling everyone can lose messages more than once: while the news spreads, and again when everyone goes back to the best path.',
          ),
          section(
            'Settings',
            `Paths are chosen every ${facts.round_s} seconds, only from links that last until the next choice. A satellite is called broken after ${Number(settings.detection_s)} s of silence, and passes news on within ${Number(settings.hop_processing_s) * 1000} ms.`,
          ),
          section(
            'What we had to assume',
            'The three ways are models: how Starlink really reacts is not public.',
            'No public list has the real cable routes or the ground stations outside the United States. A cable’s time is that of light over the shortest line on the ground, times 1.98, and stations are placed at the exit points.',
          ),
          fullPage('failure', 'The full page: the three ways side by side, a broken region, a broken ground station'),
        );
        return undefined;
      },
    },
  };
}

/** The parts of the trip before the break, as the engine gives them. */
export function partsOf(legs: NonNullable<Scenario['before']>['legs']): NonNullable<Step['trip']>['parts'] {
  return [
    { name: 'Up', ms: legs.up_ms },
    { name: 'Satellite to satellite', ms: legs.lasers_ms },
    { name: 'Down', ms: legs.down_ms },
    { name: 'Cable', ms: legs.cable_to_exit_ms + legs.cable_from_exit_ms, cable: true },
  ];
}

export const brokenTour: Tour = {
  id: 'broken-satellite',
  title: 'What happens when a satellite breaks?',
  summary: 'One satellite stops. Watch three ways to get messages moving again.',
  open,
};
