// The route between the two places the visitor chose, and how it is known: a run worked out in
// advance at first, then one worked out in the browser by the routing program (engine/client.ts
// runs it in a Web Worker), shown from its first seconds on. After a run from dish to dish the
// same program works out how a home customer's message would go (the realistic model). The
// landing page and the tours read `run` and its clock; nothing here draws.

import { Clock } from '../clock/clock';
import type { CommonData, SiteKind } from '../data/common';
import { parsePlaces, type Place } from '../data/places';
import { EngineClient, EngineFailure, engineSupported, type EnginePhase } from '../engine/client';
import { directionsFromCsv, partialDirections, type Lookups, type PartialRun, type RunShape } from '../engine/from-csv';
import { pointNames, utcSeconds, type EnginePoint, type EngineResult } from '../engine/run';
import { parseRouteStory, type Direction, type RouteStory } from '../stories/route/data';
import { HEADLINE_RULE, nearestPlace, noExitText, pairProblem, pairProblemText, runWindow, samePair, type Trip, type TripPlace } from './state';

/** Seconds of the run that pass in one second on the page. */
const SPEED = 8;
/** A place is in the country of the listed town nearest to it, if one is this close. */
const COUNTRY_WITHIN_KM = 200;

export type Customer =
  /** Not asked for yet, or on its way. */
  | { kind: 'waiting' }
  /** There and back, as far as they were worked out. */
  | { kind: 'known'; directions: readonly Direction[] }
  /** `why` is a sentence for the visitor. */
  | { kind: 'none'; why: string };

export interface Run {
  trip: Trip;
  /** 'saved': worked out in advance; 'computed': worked out here. */
  origin: 'saved' | 'computed';
  /** There and back. */
  directions: readonly Direction[];
  /** The last second known while the run is still being worked out; null: the whole run. */
  knownUntil_s: number | null;
  duration_s: number;
  start_utc: string;
  /** Where the run starts in the window of satellite positions. */
  run_start_s: number;
  customer: Customer;
}

export type JourneyState = 'saved' | 'running' | 'partial' | 'done' | 'refused' | 'cancelled' | 'error';

export interface Notice {
  kind: 'progress' | 'problem';
  text: string;
  /** Offer to try the same places again. */
  retry?: boolean;
}

/**
 * What the browser test reads of the last run computed here (not a visitor feature): `digest`
 * marks the engine's routes CSV, and window.__satsimExplore holds that run's output and request,
 * so the test can compare what the page shows with what the worker returned.
 */
interface TestHook {
  last: (EngineResult & { request: { from: TripPlace; to: TripPlace; start_utc: string; duration_s: number } }) | null;
  customer: EngineResult | null;
}
declare global {
  interface Window {
    __satsimExplore?: TestHook;
  }
}

export class Journey {
  run: Run;
  clock: Clock;
  state: JourneyState = 'saved';
  notice: Notice | null = null;
  /** A digest of the last computed run's routes CSV ('' before one). */
  digest = '';
  readonly strategies: readonly string[];
  readonly places: Promise<{ list: Place[]; error: unknown }>;
  private readonly client: EngineClient | null;
  private readonly listeners = new Set<() => void>();
  private readonly span: { start_utc: string; duration_s: number };
  /** The run on screen before the first part of a new one replaced it, until that one ends. */
  private before: { run: Run; clock: Clock } | null = null;
  private lastTrip: Trip | null = null;
  private customerStory: Promise<RouteStory> | null = null;

  private constructor(
    private readonly data: CommonData,
    private readonly story: RouteStory,
  ) {
    const { engine } = data.source.manifest;
    this.strategies = engine.strategies.filter((s) => story.settings.strategies.includes(s));
    this.span = runWindow(engine);
    this.client = engineSupported() ? new EngineClient(data.source) : null;
    window.__satsimExplore = { last: null, customer: null };
    this.places = data.source.json('places.json', parsePlaces).then(
      (list) => ({ list, error: null }),
      (error: unknown) => ({ list: [], error }),
    );
    const there = story.directions[0] as Direction;
    const back = story.directions.find((d) => d.from === there.to && d.to === there.from);
    const site = (i: number): TripPlace => {
      const s = data.sites[i];
      return { name: s?.name ?? '', lat_deg: s?.lat_deg ?? 0, lon_deg: s?.lon_deg ?? 0 };
    };
    this.run = {
      trip: { from: site(there.from), to: site(there.to) },
      origin: 'saved',
      directions: back === undefined ? [there] : [there, back],
      knownUntil_s: null,
      duration_s: story.settings.duration_s,
      start_utc: story.settings.start_utc,
      run_start_s: story.run_start_s,
      customer: { kind: 'waiting' },
    };
    this.clock = this.newClock(this.run);
  }

  static async open(data: CommonData): Promise<Journey> {
    const { manifest } = data.source;
    const [story] = await Promise.all([
      data.source.json('story-try.json', (v, c) => parseRouteStory(v, c, manifest.satellites, data.sites, manifest.settings.window_s)),
      data.positions.load(0),
    ]);
    return new Journey(data, story);
  }

  get supported(): boolean {
    return this.client !== null;
  }

  /** The settings of the runs shown here, as the saved run's file gives them. */
  get settings(): RouteStory['settings'] {
    return this.story.settings;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The trips worked out in advance for a home customer: the first visit's and Iceland's. */
  customers(): Promise<RouteStory> {
    const { manifest } = this.data.source;
    this.customerStory ??= this.data.source.json('story-customer.json', (v, c) => parseRouteStory(v, c, manifest.satellites, this.data.sites, manifest.settings.window_s));
    return this.customerStory;
  }

  /** Look up how a customer's message goes on the saved trip (a computed trip brings its own). */
  async askCustomer(): Promise<void> {
    const run = this.run;
    if (run.origin !== 'saved' || run.customer.kind === 'known') return;
    const story = await this.customers();
    if (this.run !== run) return;
    this.setCustomer(run, { kind: 'known', directions: story.directions });
  }

  /** How a customer's message goes on the trip shown, or null while or where it is not known. */
  get customer(): Direction | null {
    const { customer, directions } = this.run;
    const [there] = directions;
    return customer.kind === 'known' ? (customer.directions.find((d) => d.from === there?.from && d.to === there.to) ?? null) : null;
  }

  /** Turn the trip round: the engine always works out both ways. */
  swap(): void {
    const { run } = this;
    const [there, back] = run.directions;
    if (there === undefined || back === undefined || run.knownUntil_s !== null) return;
    this.run = { ...run, trip: { from: run.trip.to, to: run.trip.from }, directions: [back, there] };
    this.changed();
  }

  /** Work out a route between two places; what is on screen stays until its first part is known. */
  async choose(trip: Trip): Promise<void> {
    this.lastTrip = trip;
    if (this.client === null) {
      this.say('refused', {
        kind: 'problem',
        text: 'This browser cannot run the simulator: it needs WebAssembly and module Web Workers, which recent versions of Chrome, Edge, Firefox and Safari have.',
      });
      return;
    }
    const problem = pairProblem(trip);
    if (problem !== null) {
      this.client.cancel();
      this.goBack();
      this.say('refused', { kind: 'problem', text: pairProblemText(trip, problem) });
      return;
    }
    const { client, span, strategies } = this;
    this.goBack();
    const progress = (phase: EnginePhase, fraction: number): void => {
      const pct = Math.round(100 * fraction);
      this.say(this.before === null ? 'running' : 'partial', { kind: 'progress', text: phase === 'loading' ? `Loading the simulator, ${pct}%` : `Working out the route, ${pct}%` });
    };
    progress(client.loaded ? 'running' : 'loading', 0);
    const { from, to } = trip;
    const names = pointNames(from, to);
    const shape: RunShape = { directions: [[names.from, names.to], [names.to, names.from]], strategies, start_utc: span.start_utc, duration_s: span.duration_s };
    const lookups = this.lookups(names);
    /** Show the first rows as soon as the engine has them, and then more. */
    const onRows = (routesCsv: string, _steps: number, legsCsv: string): void => {
      let part: PartialRun | null;
      try {
        part = partialDirections(routesCsv, legsCsv, shape, lookups);
      } catch {
        // Whatever is wrong is reported at the end of the run, from its whole output.
        return;
      }
      if (part !== null) this.show(trip, part.directions, part.knownUntil_s);
    };
    try {
      const result = await client.run({ from, to, ...span, strategies }, { onProgress: progress, onRows });
      if (result.exitCode !== 0) throw new EngineFailure('failed', `the simulator stopped with exit status ${result.exitCode}: ${firstLine(result.stderr)}`);
      const directions = directionsFromCsv(result, shape, lookups);
      window.__satsimExplore = { last: { ...result, request: { from, to, ...span } }, customer: null };
      this.digest = digest(result.routesCsv);
      this.show(trip, directions, null);
      this.before = null;
      this.say('done', null);
    } catch (error) {
      if (error instanceof EngineFailure && error.kind === 'cancelled') return;
      this.goBack();
      const detail = error instanceof Error ? error.message : String(error);
      const text =
        error instanceof EngineFailure && error.kind === 'download'
          ? `The simulator could not be downloaded (${detail}). Check the connection and try again.`
          : `The simulator could not work out this route (${detail}).`;
      this.say('error', { kind: 'problem', text: `${text} The route on screen is still the one before.`, retry: true });
      return;
    }
    await this.computeCustomer(client, trip, shape, lookups);
  }

  cancel(): void {
    this.client?.cancel();
    this.goBack();
    this.say('cancelled', null);
  }

  retry(): void {
    if (this.lastTrip !== null) void this.choose(this.lastTrip);
  }

  dispose(): void {
    this.client?.dispose();
    this.listeners.clear();
  }

  private async computeCustomer(client: EngineClient, trip: Trip, shape: RunShape, lookups: Lookups): Promise<void> {
    const { run } = this;
    const { list } = await this.places;
    // Another trip may have been chosen while the list of places was on its way.
    if (!samePair(this.run.trip, trip) || this.lastTrip !== trip) return;
    const country = (p: TripPlace): Place | null => nearestPlace(list, p, COUNTRY_WITHIN_KM);
    const point = (p: TripPlace): EnginePoint => ({ ...p, country_code: country(p)?.countryCode ?? '' });
    try {
      const one = { ...shape, strategies: [HEADLINE_RULE] };
      const result = await client.run(
        { from: point(trip.from), to: point(trip.to), ...this.span, strategies: one.strategies, model: 'realistic' },
        { onProgress: () => undefined },
      );
      if (result.exitCode !== 0) throw new EngineFailure('failed', firstLine(result.stderr));
      const directions = directionsFromCsv(result, one, lookups);
      if (window.__satsimExplore !== undefined) window.__satsimExplore.customer = result;
      this.setCustomer(run, { kind: 'known', directions });
    } catch (error) {
      if (error instanceof EngineFailure && error.kind === 'cancelled') return;
      if (error instanceof EngineFailure && error.kind === 'no-service') {
        // The message opens with the name of the place it is about.
        const place = [trip.from, trip.to].find((p) => error.message.startsWith(`${p.name}:`)) ?? trip.from;
        this.setCustomer(run, { kind: 'none', why: noExitText(place.name, country(place)?.country ?? null) });
        return;
      }
      this.setCustomer(run, { kind: 'none', why: `A home customer’s path could not be worked out (${error instanceof Error ? error.message : String(error)}).` });
    }
  }

  /** `run`: the one it was worked out for, which may have been turned round since. */
  private setCustomer(run: Run, customer: Customer): void {
    if (!samePair(this.run.trip, run.trip)) return;
    this.run = { ...this.run, customer };
    this.changed();
  }

  /** The run's rows known so far: a new run starts its clock, a longer one keeps it. */
  private show(trip: Trip, directions: Direction[], knownUntil_s: number | null): void {
    const same = this.run.trip === trip;
    if (!same) this.before = { run: this.run, clock: this.clock };
    this.run = {
      trip,
      origin: 'computed',
      directions,
      knownUntil_s,
      duration_s: this.span.duration_s,
      start_utc: this.span.start_utc,
      run_start_s: (utcSeconds(this.span.start_utc) ?? 0) - (utcSeconds(this.data.source.manifest.settings.window_start_utc) ?? 0),
      customer: { kind: 'waiting' },
    };
    if (!same) {
      const { playing } = this.clock;
      this.clock = this.newClock(this.run);
      if (playing) this.clock.play();
    }
    this.clock.knownUntil = knownUntil_s ?? Number.POSITIVE_INFINITY;
    this.changed();
  }

  /** Back to the run that was on screen before a run that did not reach its end. */
  private goBack(): void {
    if (this.before === null) return;
    ({ run: this.run, clock: this.clock } = this.before);
    this.before = null;
    this.changed();
  }

  private newClock(run: Run): Clock {
    return new Clock({ duration_s: run.duration_s, speed: SPEED });
  }

  private say(state: JourneyState, notice: Notice | null): void {
    this.state = state;
    this.notice = notice;
    this.changed();
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }

  /** Catalogue numbers and the run's names to the exported files' indices; the two places get
   * numbers after the saved sites (only compared with a direction's ends). */
  private lookups(names: { from: string; to: string }): Lookups {
    const { satellites, sites } = this.data;
    const byNorad = new Map(satellites.norad.map((n, i) => [n, i]));
    const named = (kind: SiteKind): Map<string, number> => new Map(sites.flatMap((s, i) => (s.kind === kind ? [[s.name, i] as [string, number]] : [])));
    const [gateways, pops] = [named('gateway'), named('pop')];
    const n = sites.length;
    return {
      satellite: (norad) => byNorad.get(norad),
      city: (name) => (name === names.from ? n : name === names.to ? n + 1 : undefined),
      gateway: (name) => gateways.get(name),
      pop: (code) => pops.get(code),
    };
  }
}

/** A short digest (FNV-1a, 32 bits) of a text. */
export function digest(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function firstLine(text: string): string {
  return text.split('\n').find((l) => l.trim() !== '')?.trim() ?? 'no message';
}
