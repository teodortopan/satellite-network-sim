// "Right now": one line per rule with its route or its break at the clock's time, as the
// engine wrote it. Used by the route page and by the landing page's data drawer.

import type { CommonData } from '../../data/common';
import { formatCount, formatMs, formatSeconds } from '../../format';
import { setSwatch } from '../../ui/marks';
import { SteadyHeights } from '../../ui/steady';
import type { Direction, DropElement, StrategyRun } from './data';
import { stateAt, type RouteState } from './state';
import { CAUSE_TITLES, strategySwatch, strategyTitle } from './rules';

/** One direction of a run and the names of its two ends. */
export interface NamedDirection {
  direction: Direction;
  from: { name: string };
  to: { name: string };
}

export class Readouts {
  readonly element = document.createElement('ul');
  private readonly steady = new SteadyHeights();
  private items = new Map<string, HTMLElement>();

  constructor(private readonly data: CommonData) {
    this.element.className = 'readouts';
  }

  build(run: NamedDirection, strategies: readonly string[]): void {
    this.steady.clear();
    this.items = new Map();
    this.element.replaceChildren(
      ...strategies.map((s) => {
        const li = document.createElement('li');
        li.dataset.strategy = s;
        li.innerHTML = '<span class="readout-name"></span><span class="readout-state"></span>';
        const name = li.querySelector('.readout-name') as HTMLElement;
        name.textContent = strategyTitle(s);
        setSwatch(name, strategySwatch(s));
        this.items.set(s, li);
        return li;
      }),
    );
    this.hold(run);
  }

  /** Reserve the height of every text shown during this run, so the page stands still (ui/steady.ts). */
  hold(run: NamedDirection): void {
    for (const [s, li] of this.items) {
      const lane = run.direction.strategies[s] as StrategyRun;
      const texts = new Set<string>();
      for (let step = 0; step < lane.delay_ms.length; step++) texts.add(stateText(stateAt(lane, step), (e) => this.elementName(run, e)));
      this.steady.hold(li.querySelector('.readout-state') as HTMLElement, texts);
    }
  }

  /** What one rule does now, and what the browser test reads: the state, the route as
   * catalogue numbers (as the routes CSV writes it) and the cause of a break. */
  show(run: NamedDirection, strategy: string, state: RouteState, on: boolean): void {
    const li = this.items.get(strategy);
    if (li === undefined) return;
    li.dataset.on = String(on);
    li.dataset.state = state.kind;
    li.dataset.step = state.step === null ? '' : String(state.step);
    li.dataset.route = state.kind === 'route' ? state.interval.route.map((s) => this.data.satellites.norad[s]).join(' ') : '';
    li.dataset.delayMs = state.kind === 'route' && state.delay_ms !== null ? String(state.delay_ms) : '';
    if (state.kind === 'drop') li.dataset.cause = state.drop.cause;
    else delete li.dataset.cause;
    (li.querySelector('.readout-state') as HTMLElement).textContent = stateText(state, (e) => this.elementName(run, e));
  }

  dispose(): void {
    this.steady.dispose();
    this.element.remove();
  }

  private elementName(run: NamedDirection, e: DropElement | null): string {
    if (e === null) return '';
    const sat = (i: number): string => this.data.satellites.name[i] ?? `satellite ${i}`;
    switch (e.kind) {
      case 'satellite':
        return sat(e.sat);
      case 'link':
        return `the laser link between ${sat(e.a)} and ${sat(e.b)}`;
      case 'city':
        return e.site === run.direction.from ? run.from.name : e.site === run.direction.to ? run.to.name : '';
      case 'gateway':
        return `ground station ${this.data.sites[e.site]?.name ?? ''}`.trim();
    }
  }
}

/** What a rule's readout says about its state, in plain words. */
export function stateText(state: RouteState, name: (e: DropElement | null) => string): string {
  if (state.kind === 'route') {
    const hops = state.interval.route.length;
    return `${formatMs(state.delay_ms)} one way, through ${formatCount(hops)} ${hops === 1 ? 'satellite' : 'satellites'}`;
  }
  if (state.kind === 'drop') {
    const what = name(state.drop.element);
    const why = CAUSE_TITLES[state.drop.cause] ?? state.drop.cause.replaceAll('_', ' ');
    return `No connection for ${formatSeconds(state.drop.length_s)} (from ${formatSeconds(state.drop.start_s)}): ${why}${what === '' ? '' : ` (${what})`}`;
  }
  return 'No route';
}
