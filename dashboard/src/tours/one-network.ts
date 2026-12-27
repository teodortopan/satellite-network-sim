// Tour: how do thousands of satellites form one network? Low orbits, rings, tilts, lasers and
// the ground (docs/phase-7-redesign.md 3.4), from the data of the full page "One network from
// thousands of satellites".

import type { CommonData, Links } from '../data/common';
import { formatCount } from '../format';
import { above, beside } from '../globe/look';
import { pointScenePosition } from '../globe/paths';
import type { Pen, SatelliteLook } from '../scene/scene';
import { parseConstellationStory, type ConstellationStory, type ShellRow } from '../stories/constellation/data';
import { ACCENT } from '../theme';
import { say, word } from '../ui/definitions';
import { fullPage, section, table } from '../ui/drawer';
import { CALM, HOT, place, PLACE_SIZE, SATELLITE_SIZE } from '../tour/draw';
import type { OpenTour, Step, Tour, TourContext } from '../tour/step';

/** The middle of the North Atlantic: where the rings and the lasers are shown. */
const SHOWN = { lat_deg: 42, lon_deg: -35 };
const SMALL = '53deg';
const POLAR = '97deg';

/** The group the tour takes its example ring and satellite from. */
function mainGroup(story: ConstellationStory): ShellRow {
  const main = story.shells.find((s) => s.shell === SMALL);
  if (main === undefined) throw new Error(`story-constellation.json has no group "${SMALL}"`);
  return main;
}

export function networkWords(story: ConstellationStory, satellites: number): Pick<Step, 'title' | 'text'>[] {
  const main = mainGroup(story);
  const low = Math.min(...story.shells.map((s) => s.height_min_km));
  const high = Math.max(...story.shells.map((s) => s.height_max_km));
  const largest = Math.max(...story.shells.map((s) => s.satellites_in_planes));
  const n = story.shells.length;
  return [
    {
      title: 'Why do they fly so low?',
      text: say`These satellites are ${Math.round(low)} to ${Math.round(high)} km up, so a message gets there in under two thousandths of a second. Older internet satellites sit 36,000 km up: a quarter of a second there and back. But a low satellite sees only a small part of the Earth. So it takes ${formatCount(satellites)}.`,
    },
    {
      title: 'Why do they fly in rings?',
      text: say`Satellites in the same orbit follow each other like beads on a ring. This ring has ${main.plane_size_median}. When one drops out of sight, the next one comes up. The Earth turns underneath, so many rings are needed, side by side.`,
    },
    {
      title: 'Why are the rings tilted?',
      text: say`A ring tilted 53° passes between 53° north and 53° south, where most people live. There are ${n} ${word('group', 'groups')} with different tilts. The coloured ring belongs to the one at 97°, which also passes over the poles.`,
    },
    {
      title: 'How are they joined?',
      text: say`By ${word('laser', 'lasers')}. In this simulation each satellite aims at the one ahead, the one behind, and one beside it in the next ring.`,
    },
    {
      title: 'Would more lasers help?',
      text: say`They would give more ways round and shorter paths, but every laser is heavy and has to be aimed. The real layout is not public, so the simulator can use three. Laser links in the whole network:`,
    },
    {
      title: 'So is it one network?',
      text: say`Not by lasers alone. A laser here only joins satellites of the same ${word('group', 'group')}, because the groups drift apart. That leaves ${n} networks in space, the largest with ${formatCount(largest)} satellites. The ground joins them: the squares are ${word('ground', 'ground stations')}, and cables run between them.`,
    },
  ];
}

const LASERS: Readonly<Record<string, string>> = { three: '3 lasers each', 'plus-grid': '4 lasers each', six: '6 lasers each' };

/** The satellites one satellite is joined to. */
export function neighbours(links: Links, sat: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < links.pairs.length; i += 2) {
    const [a, b] = [links.pairs[i] as number, links.pairs[i + 1] as number];
    if (a === sat) out.push(b);
    else if (b === sat) out.push(a);
  }
  return out;
}

/** Rings: a group's satellites by plane, each in order along the orbit. */
export function ringsOf(data: CommonData['satellites'], shell: number): number[][] {
  const rings = new Map<number, number[]>();
  data.shell.forEach((s, sat) => {
    const plane = data.plane[sat];
    if (s !== shell || plane === undefined) return;
    const ring = rings.get(plane) ?? [];
    ring.push(sat);
    rings.set(plane, ring);
  });
  const order = (sat: number): number => data.indexInPlane[sat] ?? 0;
  return [...rings.values()].map((r) => r.sort((a, b) => order(a) - order(b)));
}

async function open({ data, placer, links }: TourContext): Promise<OpenTour> {
  const { manifest } = data.source;
  const story = await data.source.json('story-constellation.json', (v, c) => parseConstellationStory(v, c, data.satellites));
  const [three, six] = await Promise.all([links('three'), links('six')]);
  const shellOf = (name: string): number => Math.max(0, data.satellites.shells.indexOf(name));
  const main = mainGroup(story);
  const typical = ringsOf(data.satellites, shellOf(main.shell)).filter((r) => r.length === main.plane_size_median);
  const threeOf = new Map<number, number[]>();
  const counts = new Uint8Array(data.satellites.norad.length);
  for (const sat of three.pairs) counts[sat] = (counts[sat] ?? 0) + 1;

  const at = (sat: number): number[] | null => placer.node({ kind: 'sat', sat });
  /** The satellite nearest to a place, found once per step's start. */
  const nearest = (p: { lat_deg: number; lon_deg: number }, of: Iterable<number>): number | null => {
    const [x, y, z] = pointScenePosition(p);
    let best: number | null = null;
    let d = Number.POSITIVE_INFINITY;
    for (const sat of of) {
      const q = at(sat);
      if (q === null) continue;
      const e = Math.hypot((q[0] as number) - x, (q[1] as number) - y, (q[2] as number) - z);
      if (e < d) [best, d] = [sat, e];
    }
    return best;
  };
  const once = <T>(find: () => T | null): (() => T | null) => {
    let value: T | null = null;
    return () => (value ??= find());
  };
  const everyone = [...data.satellites.norad.keys()];
  const dish = data.sites[0] as { name: string; lat_deg: number; lon_deg: number };
  const overhead = once(() => nearest(dish, everyone));
  const ringNear = (rings: number[][]): (() => number[] | null) =>
    once(() => {
      const sat = nearest(SHOWN, rings.flat());
      return rings.find((r) => sat !== null && r.includes(sat)) ?? null;
    });
  const ring = ringNear(typical);
  const groupRings = data.satellites.shells.map((name, i) => ({ name, ring: ringNear(ringsOf(data.satellites, i)) }));
  const joined = once(() => nearest(SHOWN, everyone.filter((sat) => counts[sat] === 3 && data.satellites.shell[sat] === shellOf(SMALL))));

  const drawRing = (pen: Pen, key: string, sats: readonly number[], hot: boolean): void => {
    const points = placer.points(sats.map((sat) => ({ kind: 'sat', sat })));
    pen.line(key, [...points, ...points.slice(0, 3)], hot ? HOT : CALM);
    for (let i = 0; i + 2 < points.length; i += 3) pen.mark(points.slice(i, i + 3), 'disc', hot ? ACCENT : '#c8c8c8', hot ? SATELLITE_SIZE : 5);
  };
  /** The point of a ring furthest north, for its name. */
  const top = (sats: readonly number[]): number[] | null => {
    let best: number[] | null = null;
    for (const sat of sats) {
      const p = at(sat);
      if (p !== null && (best === null || (p[1] as number) > (best[1] as number))) best = p;
    }
    return best;
  };
  const star = (layout: Links) => (pen: Pen): void => {
    const sat = joined();
    const middle = sat === null ? null : at(sat);
    if (sat === null || middle === null) return;
    const list = threeOf.get(sat) ?? neighbours(three, sat);
    threeOf.set(sat, list);
    for (const other of neighbours(layout, sat)) {
      const p = at(other);
      if (p === null) continue;
      pen.line(`${layout.pattern}/${other}`, [...middle, ...p], HOT);
      pen.mark(p, 'disc', ACCENT, SATELLITE_SIZE);
      if (layout !== three) continue;
      const [a, b] = [data.satellites.indexInPlane[sat] ?? 0, data.satellites.indexInPlane[other] ?? 0];
      const same = data.satellites.plane[sat] === data.satellites.plane[other];
      pen.label(p, !same ? 'Next ring' : b === a + 1 || (a > b + 1 && b === 0) ? 'Ahead' : 'Behind', true);
    }
    pen.mark(middle, 'disc', '#ffffff', 14);
  };

  const window = manifest.settings.window_s;
  const still: Step['time'] = { from_s: 0, to_s: 0, speed: 1 };
  const move: Step['time'] = { from_s: 0, to_s: Math.min(600, window), speed: 25 };
  const near = above([SHOWN], 2.1);
  const dim =
    (wanted: (sat: number) => boolean) =>
    (sat: number): SatelliteLook | null =>
      wanted(sat) ? null : { color: '#606060', size: 2 };
  const views: Omit<Step, 'title' | 'text'>[] = [
    {
      look: beside(dish, 1),
      time: still,
      paint: (pen) => {
        const sat = overhead();
        const p = sat === null ? null : at(sat);
        const ground = pointScenePosition(dish);
        if (p !== null) {
          pen.line(`up/${sat}`, [...ground, ...p], HOT);
          pen.mark(p, 'disc', ACCENT, SATELLITE_SIZE);
          pen.label(p, 'Satellite');
        }
        place(pen, ground, dish.name);
      },
    },
    {
      // From beside the ring, so it is seen as a ring and not edge on.
      look: above([{ lat_deg: 58, lon_deg: 15 }]),
      time: move,
      enter: (s) => s.satellites(dim(() => false)),
      paint: (pen) => {
        const sats = ring();
        if (sats !== null) drawRing(pen, 'ring', sats, true);
      },
    },
    {
      look: above([{ lat_deg: 55, lon_deg: -40 }]),
      time: move,
      enter: (s) => s.satellites(dim(() => false)),
      paint: (pen) => {
        for (const g of groupRings) {
          const sats = g.ring();
          if (sats === null) continue;
          drawRing(pen, g.name, sats, g.name === POLAR);
          const p = top(sats);
          if (p !== null) pen.label(p, g.name.replace('deg', '°'));
        }
      },
    },
    {
      look: near,
      time: still,
      enter: (s) => s.links(three.pairs, 0.3),
      paint: star(three),
    },
    {
      look: near,
      time: still,
      bars: story.patterns
        .slice()
        .sort((a, b) => a.links - b.links)
        .map((p) => ({ name: LASERS[p.pattern] ?? p.pattern, value: p.links, text: formatCount(p.links) })),
      enter: (s) => s.links(six.pairs, 0.2),
      paint: star(six),
    },
    {
      look: above([SHOWN]),
      time: move,
      enter: (s) => s.links(three.pairs, 0.16),
      paint: (pen) => {
        data.sites.forEach((s, i) => {
          if (s.kind === 'gateway') pen.mark(placer.site(i), 'square', ACCENT, PLACE_SIZE - 3);
        });
      },
    },
  ];
  const steps = networkWords(story, data.satellites.norad.length).map((w, i) => ({ ...w, ...(views[i] as (typeof views)[number]) }));
  return {
    steps: () => steps,
    data: {
      title: 'The network in numbers',
      build: (body) => {
        body.append(
          section(
            'The groups',
            table(
              ['Tilt', 'Height', 'Satellites', 'Rings', 'In a typical ring'],
              story.shells.map((s) => [
                s.shell.replace('deg', '°'),
                `${Math.round(s.height_min_km)} to ${Math.round(s.height_max_km)} km`,
                formatCount(s.satellites_in_planes),
                formatCount(s.planes),
                String(s.plane_size_median),
              ]),
            ),
          ),
          section(
            'The lasers',
            table(
              ['Layout', 'Links', 'Along the ring', 'To other rings'],
              story.patterns.map((p) => [LASERS[p.pattern] ?? p.pattern, formatCount(p.links), formatCount(p.by_kind.in_plane), formatCount(p.by_kind.cross_plane + p.by_kind.second_cross_plane)]),
            ),
            'Two satellites share one link, so there are fewer links than lasers.',
          ),
          section(
            'What we had to assume',
            'The orbits are public: they come from tracking data. Which satellite aims its lasers at which is not public, so all three layouts are models.',
            'Satellites that are still climbing, or on their way down, are left out.',
            'The list of ground stations inside the United States is a public one, kept by volunteers. Outside it, stations are placed at known exit points.',
          ),
          fullPage('constellation', 'The full page: every satellite, every group, every layout'),
        );
        return undefined;
      },
    },
  };
}

export const networkTour: Tour = {
  id: 'one-network',
  title: 'How do 8,395 satellites form one network?',
  summary: 'Low orbits, rings of satellites and lasers: how the pieces fit together.',
  open,
};
