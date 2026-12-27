// The landing page's first screen: one path on the globe, one sentence that is both the answer
// and the form ("A message from [New York] to [London] takes 21 ms through 5 satellites"), the
// trip bar, "Why this path?" and "Pause". Choosing a place in the sentence, or on the globe,
// works out the new route at once.

import { gateByPositions } from '../clock/position-gate';
import type { Place } from '../data/places';
import { DataError } from '../data/check';
import { formatCount } from '../format';
import { above } from '../globe/look';
import { pointScenePosition } from '../globe/paths';
import type { Pen } from '../scene/scene';
import type { Direction } from '../stories/route/data';
import { stateAt } from '../stories/route/state';
import { BROKEN, drawTrip, place } from '../tour/draw';
import { button } from '../tour/player';
import type { TourContext } from '../tour/step';
import { drawParts, pathAt } from '../trip/path';
import { decodeTrip, encodeTrip, HEADLINE_RULE, headlineAt, nearestPlace, pointName, sameTrip, type Trip, type TripPlace } from '../trip/state';
import { frameLoop } from '../ui/controls';
import { word, wordButton } from '../ui/definitions';
import type { Drawer } from '../ui/drawer';
import { chosenFrom, placeIndex, PlaceBox, type Chosen, type PlaceIndex } from '../ui/place-search';
import { TripBar } from '../ui/trip-bar';
import { homeData } from './data';

/** The address of the landing page with two places in it. */
const ID = 'explore';

export class Home {
  readonly element = document.createElement('section');
  private readonly sentence = document.createElement('div');
  private readonly answer = document.createElement('span');
  /** Why no message gets through, when none does. */
  private readonly why = document.createElement('p');
  private readonly notice = document.createElement('div');
  private readonly buttons = document.createElement('div');
  private readonly trip = new TripBar();
  private readonly pause: HTMLButtonElement;
  private readonly picker = document.createElement('div');
  private from: PlaceBox;
  private to: PlaceBox;
  private places: readonly Place[] = [];
  private shownTrip: Trip | null = null;
  /** Something other than the clock changed what is drawn or said. */
  private stale = true;
  private drawnAt = Number.NaN;
  private said = '';
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly context: TourContext,
    private readonly drawer: Drawer,
  ) {
    const { journey, scene } = context;
    this.element.className = 'card home';
    this.element.setAttribute('aria-label', 'A message through space');
    this.sentence.className = 'sentence';
    this.answer.className = 'answer';
    const index: PlaceIndex = placeIndex([]);
    const events = { onChoose: () => this.choose() };
    this.from = new PlaceBox('From', index, events);
    this.to = new PlaceBox('To', index, events);
    this.sentence.append('A message from ', this.from.element, ' to ', this.to.element, ' ', this.answer);
    this.notice.className = 'notice';
    this.notice.hidden = true;
    this.pause = button('plain home-pause', 'Pause', () => {
      const { clock } = journey;
      if (clock.playing) clock.pause();
      else clock.play();
    });
    this.buttons.className = 'buttons';
    this.buttons.append(
      button('primary home-why', 'Why this path?', () => (location.hash = 'why')),
      this.pause,
    );
    // Without a path there are no parts to show: the reason takes their place, so nothing moves.
    const under = document.createElement('div');
    under.className = 'under-sentence';
    this.why.className = 'trip-why';
    under.append(this.trip.element, this.why);
    this.element.append(this.sentence, under, this.notice, this.buttons);
    this.picker.className = 'picker';
    this.picker.setAttribute('role', 'dialog');
    this.picker.setAttribute('aria-label', 'Use this place');
    this.picker.hidden = true;
    this.element.append(this.picker);

    const linked = decodeTrip(location.hash);
    this.changed();
    if (linked !== null && !sameTrip(linked, journey.run.trip)) {
      this.fill(linked);
      void journey.choose(linked);
    }
    void journey.places.then(({ list, error }) => this.placesLoaded(list, error));

    if (!scene.still && journey.state === 'saved') journey.clock.play();
    this.stops.push(journey.onChange(() => this.changed()));
    this.stops.push(scene.onPick((at) => this.offer(at)));
    const away = (e: Event): void => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target instanceof Node && this.picker.contains(e.target))) this.picker.hidden = true;
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    this.stops.push(() => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', away);
    });
    this.stops.push(frameLoop((real_s) => this.frame(real_s)));
  }

  /** Open the drawer with this route's numbers. */
  showData(): void {
    this.drawer.show(homeData(this.context));
  }

  dispose(): void {
    for (const stop of this.stops) stop();
    this.element.remove();
  }

  /** The list of places came: the boxes can search it now. */
  private placesLoaded(list: readonly Place[], error: unknown): void {
    this.places = list;
    const index = placeIndex([...list]);
    for (const box of [this.from, this.to]) box.setIndex(index);
    if (error !== null) {
      const why = error instanceof DataError ? `${error.file} ${error.problem}` : error instanceof Error ? error.message : 'an error';
      this.say('problem', `The list of places could not be loaded (${why}). Click the globe to choose a place instead.`);
    }
  }

  /** Both boxes hold a place, or go back to the one they held: work the route out. */
  private choose(): void {
    const [from, to] = [this.from.chosen, this.to.chosen];
    if (from === null || to === null) return;
    const trip = { from: placeOf(from), to: placeOf(to) };
    if (sameTrip(trip, this.context.journey.run.trip) && this.context.journey.state !== 'refused') return;
    history.replaceState(null, '', encodeTrip(ID, trip));
    void this.context.journey.choose(trip);
  }

  private fill(trip: Trip): void {
    this.from.hold(trip.from);
    this.to.hold(trip.to);
  }

  /** The journey changed: another run, more of it, its progress or a problem. */
  private changed(): void {
    const { journey, scene } = this.context;
    const { run, state, notice } = journey;
    const { from, to } = run.trip;
    this.stale = true;
    this.element.dataset.runState = state;
    this.element.dataset.run = journey.digest;
    this.element.dataset.from = from.name;
    this.element.dataset.to = to.name;
    if (this.shownTrip !== run.trip) {
      this.shownTrip = run.trip;
      scene.turnTo(above([from, to]));
      this.fill(run.trip);
    }
    // A run that was cancelled or failed: the sentence is about the route on screen again.
    if (state === 'cancelled' || state === 'error') this.fill(run.trip);
    if (state === 'done' || state === 'partial') history.replaceState(null, '', encodeTrip(ID, run.trip));
    if (state === 'cancelled') history.replaceState(null, '', run.origin === 'saved' ? '#explore' : encodeTrip(ID, run.trip));
    if (notice === null) this.say(null, '');
    else this.say(notice.kind, notice.text, notice.retry === true);
  }

  /** The line under the trip: how far a run is, or what went wrong. A run in progress takes
   * the place of the buttons, so nothing moves. */
  private say(kind: 'progress' | 'problem' | null, text: string, retry = false): void {
    const { journey } = this.context;
    const { notice } = this;
    notice.hidden = kind === null;
    this.buttons.hidden = kind === 'progress';
    if (kind === null) return;
    if (notice.dataset.kind !== kind || notice.childElementCount === 0) {
      notice.dataset.kind = kind;
      notice.setAttribute('role', kind === 'problem' ? 'alert' : 'status');
      notice.replaceChildren(document.createElement('p'));
      if (kind === 'progress') notice.append(button('plain notice-cancel', 'Cancel', () => journey.cancel()));
    }
    (notice.firstElementChild as HTMLElement).textContent = text;
    notice.querySelector('.notice-retry')?.remove();
    if (retry) notice.append(button('plain notice-retry', 'Try again', () => journey.retry()));
  }

  /** A click on the globe: offer the place under it as the start or the end. */
  private offer(at: { lat_deg: number; lon_deg: number; x: number; y: number }): void {
    const near = nearestPlace(this.places, at);
    const chosen: Chosen = near === null ? { name: pointName(at.lat_deg, at.lon_deg), lat_deg: at.lat_deg, lon_deg: at.lon_deg } : chosenFrom(near);
    const name = document.createElement('b');
    name.textContent = chosen.name;
    const use = (box: PlaceBox) => (): void => {
      this.picker.hidden = true;
      box.set(chosen);
      this.choose();
    };
    this.picker.replaceChildren(name, button('plain', 'From here', use(this.from)), button('plain', 'To here', use(this.to)));
    this.picker.hidden = false;
    const r = this.picker.getBoundingClientRect();
    this.picker.style.left = `${Math.max(12, Math.min(innerWidth - r.width - 12, at.x - r.width / 2))}px`;
    this.picker.style.top = `${Math.min(innerHeight - r.height - 12, at.y + 14)}px`;
  }

  private frame(real_s: number): void {
    const { journey, scene, data } = this.context;
    const { clock, run } = journey;
    gateByPositions(clock, data.positions, run.run_start_s);
    const wasPlaying = clock.playing;
    clock.tick(real_s);
    if (wasPlaying && clock.t >= clock.duration_s) {
      // The end of the run: from the start again.
      clock.seek(0);
      clock.play();
    }
    scene.tick(real_s, clock.playing && !clock.waiting);
    if (clock.playing || this.stale || clock.t !== this.drawnAt) {
      if (scene.draw(run.run_start_s + clock.t, clock.t, (pen) => this.paint(pen, clock.t))) {
        this.drawnAt = clock.t;
        this.stale = false;
        this.write(clock.t);
        document.body.dataset.ready = 'true';
      }
    }
    const label = clock.playing ? 'Pause' : 'Play';
    if (this.pause.textContent !== label) {
      this.pause.textContent = label;
      this.pause.setAttribute('aria-pressed', String(!clock.playing));
    }
    scene.render();
  }

  private write(t: number): void {
    const { run } = this.context.journey;
    const direction = run.directions[0] as Direction;
    this.element.dataset.t = String(t);
    const h = headlineAt(direction, { from: run.trip.from.name, to: run.trip.to.name }, t);
    const key = JSON.stringify(h);
    if (key !== this.said) {
      this.said = key;
      this.answer.dataset.state = h.kind;
      this.answer.dataset.delayMs = h.kind === 'route' ? String(h.delay_ms) : '';
      this.answer.dataset.satellites = h.kind === 'route' ? String(h.satellites) : '';
      this.answer.dataset.cause = h.kind === 'drop' || h.kind === 'never' ? h.cause : '';
      // Only what changed is written again, so a definition that is open stays where it is.
      const shape = h.kind === 'route' ? 'route' : 'words';
      if (this.answer.dataset.shape !== shape) {
        this.answer.dataset.shape = shape;
        if (shape === 'route') {
          const time = document.createElement('span');
          time.className = 'answer-time';
          time.append(document.createElement('span'), ' ', wordButton(word('ms', 'ms')));
          this.answer.replaceChildren('takes ', time, ' through ', document.createElement('span'), '.');
        } else this.answer.replaceChildren(document.createElement('span'), '.');
      }
      const parts = this.answer.querySelectorAll<HTMLElement>(':scope > span, .answer-time > span');
      if (h.kind === 'route') {
        put(parts[1], formatCount(Math.round(h.delay_ms)));
        put(parts[2], `${h.satellites} ${h.satellites === 1 ? 'satellite' : 'satellites'}`);
      } else put(parts[0], h.kind === 'none' ? 'has no path at this moment' : h.text);
      put(this.why, 'why' in h ? h.why : '');
    }
    const parts = pathAt(direction, t)?.parts ?? null;
    this.trip.element.classList.toggle('unknown', parts === null);
    if (parts !== null) this.trip.show(parts, parts.map((_, i) => i));
  }

  private paint(pen: Pen, t: number): void {
    const { placer, journey } = this.context;
    const { run } = journey;
    const { from, to } = run.trip;
    const [a, b] = [pointScenePosition(from), pointScenePosition(to)];
    const direction = run.directions[0] as Direction;
    const path = pathAt(direction, t);
    if (path !== null) drawTrip(pen, path.route.join('-'), drawParts(path, placer, a, b, null), ['up', 'lasers', 'down']);
    else {
      const strategy = direction.strategies[HEADLINE_RULE];
      const state = strategy === undefined ? null : stateAt(strategy, t);
      if (state?.kind === 'drop' && state.broken !== null) {
        const { route } = state.broken;
        pen.line(`broken/${route.join('-')}`, [...a, ...placer.points(route.map((sat) => ({ kind: 'sat', sat }))), ...b], BROKEN);
      }
    }
    place(pen, a, from.name);
    place(pen, b, to.name);
  }
}

function put(element: HTMLElement | undefined, text: string): void {
  if (element !== undefined && element.textContent !== text) element.textContent = text;
}

function placeOf(c: Chosen): TripPlace {
  return { name: c.name, lat_deg: c.lat_deg, lon_deg: c.lon_deg };
}
