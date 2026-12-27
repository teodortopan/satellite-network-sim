// A tour on the page: the card with the step's words, the bar of steps, Back and Next, and the
// step's few seconds playing on the globe.

import { frameLoop } from '../ui/controls';
import { nodes } from '../ui/definitions';
import type { Drawer } from '../ui/drawer';
import { bars, TripBar } from '../ui/trip-bar';
import type { OpenTour, Step, Tour, TourContext } from './step';

export interface PlayerEvents {
  /** After the last step. */
  onEnd: () => void;
  /** What the last step's button says. */
  endLabel: string;
}

export class TourPlayer {
  readonly element = document.createElement('section');
  private readonly stepBar = document.createElement('div');
  private readonly title = document.createElement('h1');
  private readonly text = document.createElement('p');
  private readonly figure = document.createElement('div');
  private readonly trip = new TripBar();
  private readonly state = document.createElement('p');
  private readonly clock = document.createElement('p');
  private readonly back = button('plain', 'Back', () => this.go(this.index - 1));
  private readonly next = button('primary', 'Next', () => (this.index < this.steps.length - 1 ? this.go(this.index + 1) : this.events.onEnd()));
  private readonly again = button('quiet tour-again', 'Play again', () => this.go(this.index));
  private readonly pause = button('quiet tour-pause', 'Pause', () => {
    this.playing = !this.playing;
    this.label();
  });
  private steps: readonly Step[];
  private index = 0;
  private t: number;
  private playing = true;
  private drawn = false;
  private readonly stops: (() => void)[] = [];

  constructor(
    tour: Tour,
    private readonly open: OpenTour,
    private readonly context: TourContext,
    private readonly drawer: Drawer,
    private readonly events: PlayerEvents,
  ) {
    const { element } = this;
    element.className = 'card tour';
    element.dataset.tour = tour.id;
    element.setAttribute('aria-label', tour.title);
    this.stepBar.className = 'steps';
    const words = document.createElement('div');
    words.className = 'tour-words';
    words.setAttribute('aria-live', 'polite');
    this.title.className = 'tour-title';
    this.text.className = 'tour-text';
    words.append(this.title, this.text, this.figure);
    this.state.className = 'now-state';
    this.clock.className = 'now-clock';
    const now = document.createElement('div');
    now.className = 'now';
    now.append(this.state, this.clock);
    const row = document.createElement('div');
    row.className = 'buttons';
    row.append(
      this.back,
      this.next,
      this.again,
      this.pause,
      button('quiet tour-data', 'Show me the data', () => this.drawer.show(open.data)),
    );
    element.append(this.stepBar, words, this.trip.element, now, row);

    this.steps = open.steps();
    this.t = this.steps[0]?.time.from_s ?? 0;
    this.buildStepBar();
    this.go(0);
    if (open.onChange !== undefined) {
      this.stops.push(
        open.onChange(() => {
          this.steps = open.steps();
          this.index = Math.min(this.index, this.steps.length - 1);
          this.buildStepBar();
          this.write();
        }),
      );
    }
    const key = (e: KeyboardEvent): void => {
      if (this.drawer.open || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (e.key === 'ArrowRight') this.next.click();
      if (e.key === 'ArrowLeft' && this.index > 0) this.back.click();
    };
    document.addEventListener('keydown', key);
    this.stops.push(() => document.removeEventListener('keydown', key));
    this.stops.push(frameLoop((real_s) => this.frame(real_s)));
  }

  dispose(): void {
    for (const stop of this.stops) stop();
    const { scene } = this.context;
    scene.satellites();
    scene.spread(null);
    scene.links(null);
    this.element.remove();
  }

  private get step(): Step {
    return this.steps[this.index] as Step;
  }

  private go(index: number): void {
    const { scene } = this.context;
    this.index = Math.max(0, Math.min(this.steps.length - 1, index));
    const { step } = this;
    scene.satellites();
    scene.spread(null);
    scene.links(null);
    step.enter?.(scene);
    scene.turnTo(step.look);
    // Without motion the step shows how its few seconds end.
    this.t = scene.still ? step.time.to_s : step.time.from_s;
    this.playing = !scene.still;
    this.drawn = false;
    this.write();
  }

  private write(): void {
    const { step } = this;
    this.element.dataset.step = String(this.index + 1);
    this.title.textContent = step.title;
    this.text.replaceChildren(...nodes(step.text));
    this.figure.replaceChildren(...(step.bars === undefined ? [] : [bars(step.bars)]));
    this.trip.element.hidden = step.trip === undefined;
    if (step.trip !== undefined) this.trip.show(step.trip.parts, step.trip.active);
    (this.state.parentElement as HTMLElement).hidden = step.now === undefined;
    this.back.disabled = this.index === 0;
    this.next.textContent = this.index < this.steps.length - 1 ? 'Next' : this.events.endLabel;
    [...this.stepBar.children].forEach((b, i) => {
      b.classList.toggle('done', i < this.index);
      if (i === this.index) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    this.label();
    this.drawn = false;
  }

  private label(): void {
    this.pause.textContent = this.playing ? 'Pause' : 'Play';
    this.pause.setAttribute('aria-pressed', String(!this.playing));
    const { from_s, to_s } = this.step.time;
    this.again.hidden = !(to_s > from_s && this.t >= to_s);
  }

  private buildStepBar(): void {
    if (this.stepBar.children.length === this.steps.length) return;
    this.stepBar.replaceChildren(
      ...this.steps.map((s, i) => {
        const b = button('', '', () => this.go(i));
        b.setAttribute('aria-label', `Step ${i + 1} of ${this.steps.length}: ${s.title}`);
        return b;
      }),
    );
  }

  private frame(real_s: number): void {
    const { scene, data } = this.context;
    const { step } = this;
    scene.tick(real_s, this.playing);
    if (this.playing && this.t < step.time.to_s) {
      this.t = Math.min(step.time.to_s, this.t + real_s * step.time.speed);
      if (this.t >= step.time.to_s) this.label();
    }
    if (this.playing || !this.drawn) {
      this.drawn = scene.draw(this.t, this.t, (pen) => step.paint(pen, this.t));
      if (!this.drawn) data.positions.readyUntil(this.t, step.time.to_s);
      else {
        const now = step.now?.(this.t);
        if (now !== undefined) {
          write(this.state, now.state);
          write(this.clock, now.clock);
        }
        this.element.dataset.t = String(this.t);
        document.body.dataset.ready = 'true';
      }
    }
    scene.render();
  }
}

function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  if (className !== '') b.className = className;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
