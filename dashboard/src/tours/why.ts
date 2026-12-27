// Tour: why does a message take this path? Follows one message on the pair of the landing page,
// at the second the landing page showed, part by part, then a home customer's message on the
// same trip, then one from Iceland (docs/phase-7-redesign.md 3.1). Every number is the
// engine's: the parts of a path, the straight line between the two places.

import { townOf, type Site } from '../data/common';
import { formatCount, formatMany, formatTimes } from '../format';
import { groundDistanceKm } from '../globe/coords';
import { above, around, beside } from '../globe/look';
import { pointScenePosition } from '../globe/paths';
import type { Pen } from '../scene/scene';
import type { Direction, RouteStory } from '../stories/route/data';
import { drawParts, pathAt, type PartKind, type PathNow } from '../trip/path';
import type { TripPlace } from '../trip/state';
import { say, word, type Rich } from '../ui/definitions';
import { fullPage, section, table } from '../ui/drawer';
import { tenths } from '../ui/trip-bar';
import { drawTrip, place, QUIET } from '../tour/draw';
import type { OpenTour, Step, Tour, TourContext } from '../tour/step';

const whole = (v: number): string => formatCount(Math.round(v));

/** What the words need of a trip, at one second of a run. */
export interface TripFacts {
  from: TripPlace;
  to: TripPlace;
  path: PathNow;
  straight: Direction['straight'];
  /** The exit point (a site) in the realistic model. */
  exit: Site | null;
  /** The ground station the path comes down to. */
  station: Site | null;
}

export type CustomerFacts = { kind: 'known'; trip: TripFacts } | { kind: 'waiting' } | { kind: 'none'; why: string };

/** One step's words, without its picture. */
export interface StepWords {
  key: 'up' | 'across' | 'down' | 'fast' | 'customer' | 'cable' | 'iceland';
  title: string;
  text: Rich;
}

const ms = (path: PathNow, kind: PartKind): number => path.parts?.find((p) => p.kind === kind)?.ms ?? 0;
const km = (path: PathNow, kind: PartKind): number => path.parts?.find((p) => p.kind === kind)?.km ?? 0;

/** A path this much longer than light in a straight line is still said to come close to it. */
const CLOSE_TO_LIGHT = 1.35;

/** From here on, a slow path is slow because it bends, not because the places are close. */
const FAR_KM = 2500;

/** The words of the tour for these trips (spec 3.1, with its second wordings). */
export function whyWords(dish: TripFacts, customer: CustomerFacts, iceland: TripFacts): StepWords[] {
  const [A, B] = [dish.from.name, dish.to.name];
  const { path, straight } = dish;
  const hops = path.route.length - 1;
  const cable = word('cable', 'cable');
  const out: StepWords[] = [
    {
      key: 'up',
      title: 'Why does it go up first?',
      text: say`A dish in ${A} can only talk to the sky. It picks a satellite well above the horizon, clear of buildings and hills. This one is ${whole(km(path, 'up'))} km away. Satellites fly low, so getting there takes just ${tenths(ms(path, 'up'))} ${word('ms', 'ms')}.`,
    },
    hops === 0
      ? {
          key: 'across',
          title: 'Why only one satellite?',
          text: say`It is high enough to see both places at once, so it can hand the message straight down.`,
        }
      : {
          key: 'across',
          title: hops === 1 ? 'Why two satellites?' : 'Why so many satellites?',
          text: say`The Earth is round, and one satellite sees only a small part of it. This one can’t see ${B}, so it passes the message on by ${word('laser', 'laser')}, ${formatTimes(hops)}. In this simulation each satellite has lasers to three others at most, so the path can’t be straight.`,
        },
    {
      key: 'down',
      title: 'Why does it come down there?',
      text: say`${B} can see this satellite well above the horizon, so no more hops are needed. The message drops ${whole(km(path, 'down'))} km to a dish there. The whole trip took ${tenths(path.delay_ms)} ms.`,
    },
  ];
  if (straight !== null) {
    const slower = path.delay_ms > straight.cable_ms;
    const why = say`light is a third slower inside glass`;
    out.push({
      key: 'fast',
      title: `Is ${whole(path.delay_ms)} ms fast?`,
      text: slower
        ? straight.km > FAR_KM
          ? say`Not this time. This path has to bend so much that a ${cable} would be quicker, although ${why} and cables bend around coasts and mountains.`
          : say`For places this close it is not: the way up and down is longer than the way across. Far apart, space wins over a ${cable}, because ${why} and cables bend around coasts and mountains.`
        : path.delay_ms <= CLOSE_TO_LIGHT * straight.light_ms
          ? say`Nothing beats light in a straight line, and this path comes close. A ${cable} is slower for two reasons: ${why}, and cables bend around coasts and mountains.`
          : say`Nothing beats light in a straight line, and this path has to bend. A ${cable} is slower still, for two reasons: ${why}, and cables bend around coasts and mountains.`,
    });
  }
  const no = say`No. That path needs a dish at both ends, and a website has none: it is on the ordinary internet.`;
  const ground = word('ground', 'ground station');
  if (customer.kind !== 'known') {
    out.push({
      key: 'customer',
      title: 'Does every message go this way?',
      text: customer.kind === 'waiting' ? say`${no} A home customer’s message comes back down to a ${ground} instead. Your browser is still working this part out.` : say`${no} A home customer’s message comes back down to a ${ground} instead. ${customer.why}`,
    });
  } else {
    const c = customer.trip;
    const exit = townOf(c.exit ?? undefined);
    out.push({
      key: 'customer',
      title: 'Does every message go this way?',
      text: c.path.route.length === 1 ? say`${no} So a home customer’s message comes straight back down, to a ${ground}, and joins the cables there.` : say`${no} So a home customer’s message comes back down to a ${ground}, and joins the cables there.`,
    });
    const exitPoint = word('exit', 'exit point');
    const less = c.path.delay_ms < path.delay_ms;
    const compared = less
      ? say`Between these two places that is even quicker: ${whole(c.path.delay_ms)} ms, not ${whole(path.delay_ms)}.`
      : say`That is why it takes ${whole(c.path.delay_ms)} ms, not ${whole(path.delay_ms)}.`;
    const { onward } = c.path;
    out.push(
      onward === null || onward.km < 1
        ? {
            key: 'cable',
            title: 'Where does it join the internet?',
            text: say`A customer joins the internet at one fixed ${exitPoint}. For ${A}, that is ${exit}, which is where this message is going, so it hardly needs a cable. It takes ${whole(c.path.delay_ms)} ms in all.`,
          }
        : {
            key: 'cable',
            title: 'Why a cable from there?',
            text: say`A customer joins the internet at one fixed ${exitPoint}. For ${A}, that is ${exit === A ? `${A} itself` : exit}. From there on it is ordinary cable: ${whole(onward.km)} km, and ${Math.round((100 * onward.ms) / c.path.delay_ms)}% of the time. ${compared}`,
          },
    );
  }
  const n = iceland.path.route.length - 1;
  out.push({
    key: 'iceland',
    title: 'So when do the lasers matter?',
    text: say`When no ground station is near. Iceland has none in this simulation, so a message from ${iceland.from.name} crosses ${formatMany(n, 'laser link')}, ${whole(km(iceland.path, 'lasers'))} km, to reach the station in ${townOf(iceland.station ?? undefined)}. If one of those satellites breaks, there is trouble.`,
  });
  return out;
}

/** The second nearest to `t` with a route, or null. */
export function secondWithRoute(direction: Direction, t: number, duration_s: number): number | null {
  const at = Math.floor(t);
  for (let d = 0; d <= duration_s; d++) {
    for (const s of [at + d, at - d]) if (s >= 0 && s <= duration_s && pathAt(direction, s) !== null) return s;
  }
  return null;
}

async function open(context: TourContext): Promise<OpenTour> {
  const { journey, data, placer } = context;
  const story = await journey.customers();
  void journey.askCustomer();
  const fixed = Math.floor(journey.clock.t);

  const steps = (): Step[] => {
    const { run } = journey;
    const direction = run.directions[0] as Direction;
    const t = secondWithRoute(direction, Math.min(fixed, run.knownUntil_s ?? run.duration_s), run.knownUntil_s ?? run.duration_s);
    const path = t === null ? null : pathAt(direction, t);
    const { from, to } = run.trip;
    const moment = (s: number): Step['time'] => ({ from_s: s, to_s: s, speed: 1 });
    if (t === null || path === null) {
      return [
        {
          title: 'Why is there no path?',
          text: say`No satellites joined ${from.name} and ${to.name} at any moment of these minutes. Go back and choose two other places.`,
          look: above([from, to]),
          time: moment(run.run_start_s),
          paint: (pen) => [from, to].forEach((p) => place(pen, pointScenePosition(p), p.name)),
        },
      ];
    }
    const at = moment(run.run_start_s + t);
    const facts = (d: Direction, p: PathNow, ends: { from: TripPlace; to: TripPlace }): TripFacts => ({
      ...ends,
      path: p,
      straight: d.straight,
      exit: d.exit === null ? null : (data.sites[d.exit] ?? null),
      station: p.gateway === null ? null : (data.sites[p.gateway] ?? null),
    });
    const dish = facts(direction, path, { from, to });
    const other = journey.customer;
    const s = other === null ? null : secondWithRoute(other, t, run.knownUntil_s ?? run.duration_s);
    const theirs = other === null || s === null ? null : pathAt(other, s);
    const customer: CustomerFacts =
      other !== null && theirs !== null
        ? { kind: 'known', trip: facts(other, theirs, { from, to }) }
        : run.customer.kind === 'none'
          ? run.customer
          : other !== null
            ? { kind: 'none', why: 'On this trip it has no path in these minutes.' }
            : { kind: 'waiting' };
    const iceland = icelandFacts(story, data.sites, facts);

    const paintTrip = (pen: Pen, name: string, trip: TripFacts, active: readonly PartKind[]): void => {
      const [a, b] = [pointScenePosition(trip.from), pointScenePosition(trip.to)];
      const exit = trip.exit === null ? null : pointScenePosition(trip.exit);
      const parts = drawParts(trip.path, placer, a, b, exit);
      drawTrip(pen, `${name}/${trip.path.route.join('-')}`, parts, active);
      const down = parts.find((p) => p.kind === 'down')?.points.slice(-3);
      const atEnd = trip.station === null || down === undefined;
      const near = (p: TripPlace): boolean => trip.station !== null && groundDistanceKm(p, trip.station) < 150;
      place(pen, a, near(trip.from) ? `Dish and ground station, ${trip.from.name}` : trip.from.name);
      if (trip.path.gateway === null || parts.some((p) => p.kind === 'cable')) place(pen, b, trip.to.name);
      if (!atEnd && !near(trip.from)) place(pen, down, `Ground station, ${townOf(trip.station ?? undefined)}`);
      const cable = parts.find((p) => p.kind === 'cable')?.points;
      if (cable !== undefined && active.includes('cable')) pen.label(cable.slice(3 * Math.floor(cable.length / 6), 3 * Math.floor(cable.length / 6) + 3), 'Cable');
    };
    /** The height of the first or the last satellite, beside it. */
    const height = (pen: Pen, trip: TripFacts, last: boolean): void => {
      const { heights_km, route } = trip.path;
      const node = placer.node({ kind: 'sat', sat: route[last ? route.length - 1 : 0] as number });
      if (heights_km !== null && node !== null) pen.label(node, `About ${Math.round((last ? heights_km.last : heights_km.first) / 10) * 10} km up`);
    };
    const bar = (trip: TripFacts, kinds: readonly PartKind[]): Pick<Step, 'trip'> => {
      const { parts } = trip.path;
      return parts === null ? {} : { trip: { parts, active: parts.flatMap((p, i) => (kinds.includes(p.kind) ? [i] : [])) } };
    };
    const wide = above([from, to]);

    const pictures: Record<StepWords['key'], () => Omit<Step, 'title' | 'text'>> = {
      up: () => ({
        look: beside(from),
        time: at,
        ...bar(dish, ['up']),
        paint: (pen) => {
          paintTrip(pen, 'dish', dish, ['up']);
          height(pen, dish, false);
        },
      }),
      across: () => {
        const kinds: PartKind[] = path.route.length === 1 ? ['up', 'down'] : ['lasers'];
        return { look: wide, time: at, ...bar(dish, kinds), paint: (pen) => paintTrip(pen, 'dish', dish, kinds) };
      },
      down: () => ({
        look: beside(to),
        time: at,
        ...bar(dish, ['down']),
        paint: (pen) => {
          paintTrip(pen, 'dish', dish, ['down']);
          height(pen, dish, true);
        },
      }),
      fast: () => ({
        look: wide,
        time: at,
        bars:
          dish.straight === null
            ? []
            : [
                { name: 'Light, straight', value: dish.straight.light_ms, text: `${whole(dish.straight.light_ms)} ms` },
                { name: 'This path', value: path.delay_ms, text: `${whole(path.delay_ms)} ms` },
                { name: 'Cable only', value: dish.straight.cable_ms, text: `${whole(dish.straight.cable_ms)} ms` },
              ],
        paint: (pen) => paintTrip(pen, 'dish', dish, ['up', 'lasers', 'down']),
      }),
      customer: () => {
        if (customer.kind !== 'known') return { look: wide, time: at, paint: (pen) => paintTrip(pen, 'dish', dish, []) };
        const { trip } = customer;
        const far = trip.station === null || groundDistanceKm(from, trip.station) > 1200;
        return {
          look: far && trip.station !== null ? around(from, trip.station) : beside(from),
          time: moment(run.run_start_s + (s ?? t)),
          ...bar(trip, ['up', 'lasers', 'down']),
          paint: (pen) => paintTrip(pen, 'customer', trip, ['up', 'lasers', 'down']),
        };
      },
      cable: () => {
        const { trip } = customer as Extract<CustomerFacts, { kind: 'known' }>;
        return {
          look: wide,
          time: moment(run.run_start_s + (s ?? t)),
          ...bar(trip, ['cable']),
          paint: (pen) => {
            // The path from dish to dish, to compare with.
            const space = placer.points(path.route.map((sat) => ({ kind: 'sat', sat })));
            pen.line(`space/${path.route.join('-')}`, [...pointScenePosition(from), ...space, ...pointScenePosition(to)], QUIET);
            paintTrip(pen, 'customer', trip, ['cable']);
          },
        };
      },
      iceland: () => ({
        look: around(iceland.trip.from, iceland.trip.station ?? iceland.trip.to),
        time: moment(iceland.at_s),
        ...bar(iceland.trip, ['lasers']),
        paint: (pen) => paintTrip(pen, 'iceland', iceland.trip, ['lasers']),
      }),
    };
    return whyWords(dish, customer, iceland.trip).map((w) => ({ title: w.title, text: w.text, ...pictures[w.key]() }));
  };

  return { steps, onChange: (changed) => journey.onChange(changed), data: { title: 'The numbers of this trip', build: (body) => fillData(body, context, fixed, story) } };
}

/** Reykjavik to London, a customer's message: its first second with a route. */
function icelandFacts(
  story: RouteStory,
  sites: readonly Site[],
  facts: (d: Direction, p: PathNow, ends: { from: TripPlace; to: TripPlace }) => TripFacts,
): { trip: TripFacts; at_s: number } {
  const direction = story.directions.find((d) => sites[d.from]?.name === 'Reykjavik');
  if (direction === undefined) throw new Error('story-customer.json has no trip from Reykjavik');
  const t = secondWithRoute(direction, 0, story.settings.duration_s);
  const path = t === null ? null : pathAt(direction, t);
  if (t === null || path === null) throw new Error('the trip from Reykjavik has no path');
  const end = (i: number): TripPlace => sites[i] as Site;
  return { trip: facts(direction, path, { from: end(direction.from), to: end(direction.to) }), at_s: story.run_start_s + t };
}

function fillData(body: HTMLElement, { journey, data }: TourContext, fixed: number, story: RouteStory): undefined {
  const { run } = journey;
  const rows = (d: Direction | null): string[][] => {
    const t = d === null ? null : secondWithRoute(d, Math.min(fixed, run.knownUntil_s ?? run.duration_s), run.knownUntil_s ?? run.duration_s);
    const path = d === null || t === null ? null : pathAt(d, t);
    if (path?.parts === null || path === null) return [];
    return [...path.parts.map((p) => [p.name, `${whole(p.km)} km`, `${tenths(p.ms)} ms`]), ['Together', '', `${tenths(path.delay_ms)} ms`]];
  };
  const { from, to } = run.trip;
  body.append(section(`${from.name} to ${to.name}, dish to dish`, table(['Length', 'Time'], rows(run.directions[0] ?? null))));
  const customer = rows(journey.customer);
  if (customer.length > 0) body.append(section('A home customer’s message', table(['Length', 'Time'], customer)));
  const { straight } = run.directions[0] ?? { straight: null };
  if (straight !== null) {
    body.append(
      section(
        'The straight line between them',
        table(['Time'], [
          [`Light, ${whole(straight.km)} km`, `${tenths(straight.light_ms)} ms`],
          ['A cable, with its bends', `${tenths(straight.cable_ms)} ms`],
        ]),
      ),
    );
  }
  body.append(
    section(
      'What we had to assume',
      'No public list has the real cable routes. A cable’s time here is that of light over the shortest line on the ground, times 1.98: 1.47 because light is slower in glass, and 1.35 for the bends.',
      'No public list has the ground stations outside the United States. They are placed at the exit points, and Iceland, which has no exit point, has no ground station.',
      'A customer’s dish uses the highest satellite in its sky, and lasers join only satellites of the same group. So for some seconds a customer’s path can take a long way round, and come down on another continent.',
      'Travel time is the time light takes along the path. Time inside satellites, dishes and computers is left out.',
    ),
    section('Settings', `New paths are chosen every ${story.settings.replan_s} seconds. The satellites are those of ${data.source.manifest.snapshot}, where they really were.`),
    fullPage('route', 'The full page: six pairs of cities over two hours'),
  );
  return undefined;
}

export const whyTour: Tour = {
  id: 'why',
  title: 'Why does a message take this path?',
  summary: 'Up to space, across, down to a ground station and into a cable: follow one message and see the reason for each part.',
  open,
};
