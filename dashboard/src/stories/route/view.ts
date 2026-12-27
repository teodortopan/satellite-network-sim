// One route between two places, replayed on a globe: the line each strategy (rule for choosing
// a route) holds at the clock's time, what broke when there is no connection, a readout per
// rule, the clock, the delay charts and the summary table.
//
// The view keeps one WebGL stage for its whole life; show() swaps in another run (another
// direction or pair) without creating a new one.

import { BufferAttribute, DynamicDrawUsage, type Points } from 'three';
import { Clock } from '../../clock/clock';
import { ClockView } from '../../clock/clock-view';
import { gateByPositions } from '../../clock/position-gate';
import type { CommonData, Links } from '../../data/common';
import { dotGeometry, dots, shapeArray, type ThickPath } from '../../globe/layers';
import { PathPlacer, pointScenePosition, routeNodes, siteScenePositions } from '../../globe/paths';
import { SatelliteField } from '../../globe/satellite-field';
import { rgbArray, Stage } from '../../globe/stage';
import { dot, droppedColor, DOTTED, line, MARKS, STRATEGY_STYLES, strategyStyle, THEME } from '../../theme';
import { frameLoop, toggle } from '../../ui/controls';
import { legendList } from '../../ui/intro';
import { DelayCharts } from './chart';
import type { Direction, DropElement, StrategyRun } from './data';
import { Readouts } from './readouts';
import { STRATEGY_TITLES, strategySwatch, strategyTitle } from './rules';
import { stateAt } from './state';
import { summaryTable } from './table';

const START_SPEED = 30;
const CAMERA_DISTANCE = 3.9;
const SAT_SIZE = 2;
/** At most this many crosses for what broke (two per rule: a laser link has two ends). */
const CAUSE_CAPACITY = 16;
const LINK_OPACITY = 0.08;
/** A place given by coordinate: the end of a route. */
export interface Endpoint {
  name: string;
  lat_deg: number;
  lon_deg: number;
}

export interface RouteRunSettings {
  strategies: readonly string[];
  duration_s: number;
  /** Seconds per step; this view reads 1 s steps. */
  step_s: number;
  replan_s: number;
  pattern: string;
}

/**
 * One direction of one run. `direction.from` and `direction.to` are the numbers its drop
 * elements of kind `city` use for the two ends (for the saved story, indexes into the sites);
 * the ends are drawn at `from` and `to`, by coordinate.
 */
export interface RouteRun {
  settings: RouteRunSettings;
  /** Where the run starts in the position window, in seconds. */
  run_start_s: number;
  direction: Direction;
  from: Endpoint;
  to: Endpoint;
}

export interface ShowOptions {
  /** The rules to show, in this order; default: all of the run's. Each must be in the run. */
  strategies?: readonly string[];
}

interface Shown {
  run: RouteRun;
  strategies: readonly string[];
  /** The two ends' numbers for the placer. */
  from: number;
  to: number;
  charts: DelayCharts;
  clock: Clock;
  clockView: ClockView;
}

export class RouteView {
  /** The view's root; data-from and data-to name the shown direction's ends. */
  readonly element: HTMLElement;
  /** The bar of controls; put the page's own controls (a pair menu, a direction) in here. */
  readonly controls: HTMLElement;
  private readonly toggles: HTMLElement;
  private readonly readouts: Readouts;
  private readonly stage: Stage;
  private readonly field: SatelliteField;
  private readonly placer: PathPlacer;
  private readonly lines = new Map<string, ThickPath>();
  private readonly causePosition: BufferAttribute;
  private readonly causeDots: Points;
  private endDots: Points | null = null;
  private shownSet = new Set<string>();
  private current: Shown | null = null;
  private drawn_t = Number.NaN;
  /** What each line shows now (a route or a drop, by its start), to lay its dashes when it changes. */
  private readonly onLine = new Map<string, string>();
  private readonly stop: () => void;

  constructor(
    host: HTMLElement,
    private readonly data: CommonData,
    links: Links,
  ) {
    this.element = document.createElement('div');
    this.element.className = 'route-view';
    this.element.innerHTML = `
      <div class="control-bar">
        <div class="page-controls"></div>
        <div class="control-group">
          <span class="control-label">Rules for choosing a route</span>
          <div class="toggles" role="group" aria-label="Rules for choosing a route"></div>
        </div>
        <div class="control-group">
          <span class="control-label">On the globe</span>
          <div class="layer-toggles" role="group" aria-label="On the globe"></div>
        </div>
      </div>
      <div class="stage">
        <div class="stage-globe" role="img" aria-label="A globe with the satellites and the route of each rule"></div>
        <aside class="stage-side">
          <h2>Right now</h2>
          <div class="legend-host"></div>
        </aside>
      </div>
      <div class="clock-dock"></div>
      <div class="panels">
        <section class="panel chart-panel">
          <h2>Travel time, second by second</h2>
          <p class="panel-note">How long a message takes, one way, under each rule. Grey hatching: no
            connection. Small ticks at the bottom: the route switched. Click a chart to move the clock there.</p>
          <div class="chart-host"></div>
        </section>
        <section class="panel table-panel">
          <h2>The whole run in numbers</h2>
          <p class="panel-note">One column per rule. A switch is a change from one route to another with no break between them.</p>
          <div class="table-host"></div>
        </section>
      </div>`;
    host.append(this.element);
    const el = (selector: string): HTMLElement => this.element.querySelector(selector) as HTMLElement;
    this.controls = el('.page-controls');
    this.toggles = el('.toggles');
    this.readouts = new Readouts(data);
    el('.stage-side h2').after(this.readouts.element);
    el('.legend-host').append(
      legendList([
        [dot(MARKS.city), 'The two places'],
        [dot({ color: MARKS.satellite.color, shape: 'disc' }), 'A satellite'],
        [line({ color: THEME.links, width: 1, dash: [] }, 0.6), 'Laser links between satellites'],
        [line({ color: droppedColor(THEME.chalk), width: 3, dash: DOTTED }), 'No connection: the last route, dotted'],
        [dot(MARKS.cause), 'What broke'],
      ]),
    );

    this.stage = new Stage(el('.stage-globe'));
    this.field = new SatelliteField(data, links.pairs);
    this.placer = new PathPlacer(this.field, siteScenePositions(data));
    // The satellites and their laser links, which one switch hides: thousands of dots make a
    // place hard to find and to click. The routes, the two places and what broke stay.
    const linkLines = this.field.segments(THEME.links, LINK_OPACITY);
    const satDots = this.field.points(this.field.shellColors, new Float32Array(this.field.count).fill(SAT_SIZE), this.stage.dotMaterial());
    this.stage.add(linkLines);
    this.stage.add(satDots);
    const globe = el('.stage-globe');
    globe.dataset.satellitesShown = 'true';
    el('.layer-toggles').append(
      toggle({ value: 'satellites', text: 'Satellites' }, true, dot({ color: MARKS.satellite.color, shape: 'disc' }), (on) => {
        linkLines.visible = on;
        satDots.visible = on;
        globe.dataset.satellitesShown = String(on);
        this.stage.invalidate();
      }),
    );
    // Widest first, so routes the rules share show as nested stripes of every style.
    for (const s of Object.keys(STRATEGY_STYLES).sort((a, b) => strategyStyle(b).globeWidth - strategyStyle(a).globeWidth)) this.lineOf(s);

    this.causePosition = new BufferAttribute(new Float32Array(CAUSE_CAPACITY * 3), 3);
    this.causePosition.setUsage(DynamicDrawUsage);
    this.causeDots = dots(
      dotGeometry(
        this.causePosition,
        rgbArray(Array<string>(CAUSE_CAPACITY).fill(MARKS.cause.color)),
        new Float32Array(CAUSE_CAPACITY).fill(13),
        undefined,
        undefined,
        shapeArray(Array(CAUSE_CAPACITY).fill(MARKS.cause.shape)),
      ),
      this.stage.dotMaterial(),
    );
    this.causeDots.renderOrder = 3;
    this.causeDots.geometry.setDrawRange(0, 0);
    this.stage.add(this.causeDots);

    this.stop = frameLoop((real_s) => this.frame(real_s));
  }

  /** Show one direction of a run: a new clock at 0, its charts, table, readouts and lines. */
  show(run: RouteRun, options: ShowOptions = {}): void {
    if (run.settings.step_s !== 1) throw new RangeError(`a run of ${run.settings.step_s} s steps; this view reads 1 s steps`);
    const strategies = [...(options.strategies ?? run.settings.strategies)];
    for (const s of strategies) {
      if (run.direction.strategies[s] === undefined) throw new RangeError(`the run has no rule ${s}`);
    }
    if (strategies.length === 0) throw new RangeError('no rule to show');

    this.current?.charts.dispose();
    this.current?.clockView.dispose();

    const from = this.placer.setExtraSites([...pointScenePosition(run.from), ...pointScenePosition(run.to)]);
    const to = from + 1;
    this.element.dataset.from = run.from.name;
    this.element.dataset.to = run.to.name;

    this.shownSet = new Set(strategies);
    this.buildToggles(strategies);
    this.readouts.build(run, strategies);

    const clock = new Clock({ duration_s: run.settings.duration_s, speed: START_SPEED });
    const clockView = new ClockView(clock, { marks: [], spans: [], holdLabel: '' });
    (this.element.querySelector('.clock-dock') as HTMLElement).append(clockView.element);
    const charts = new DelayCharts(strategies, run.direction, run.settings.duration_s, STRATEGY_TITLES, (t) => clock.seek(t));
    charts.setShown(this.shownSet);
    (this.element.querySelector('.chart-host') as HTMLElement).replaceChildren(charts.element);
    (this.element.querySelector('.table-host') as HTMLElement).replaceChildren(summaryTable(strategies, STRATEGY_TITLES, run.direction));
    this.current = { run, strategies, from, to, charts, clock, clockView };

    if (this.endDots !== null) {
      this.stage.scene.remove(this.endDots);
      this.endDots.geometry.dispose();
    }
    this.endDots = this.stage.fixedDots(
      [...this.placer.site(from), ...this.placer.site(to)],
      [MARKS.city.color, MARKS.city.color],
      [11, 11],
      [MARKS.city.shape, MARKS.city.shape],
    );
    this.stage.add(this.endDots);
    this.look(run.from, run.to);

    this.onLine.clear();
    this.drawn_t = Number.NaN;
  }

  /** Turn the globe to look at two places (from above the middle of them). */
  look(a: Endpoint, b: Endpoint): void {
    const pa = pointScenePosition(a);
    const pb = pointScenePosition(b);
    const mid = [0, 1, 2].map((k) => (pa[k] as number) + (pb[k] as number));
    this.stage.globe.lookFrom(Math.hypot(...mid) < 1e-6 ? pa : mid, CAMERA_DISTANCE);
  }

  dispose(): void {
    this.stop();
    this.readouts.dispose();
    this.current?.charts.dispose();
    this.current?.clockView.dispose();
    this.current = null;
    this.stage.dispose();
    this.element.remove();
  }

  private lineOf(s: string): ThickPath {
    let path = this.lines.get(s);
    if (path === undefined) {
      const style = strategyStyle(s);
      path = this.stage.path(style.color, style.globeWidth);
      this.lines.set(s, path);
    }
    return path;
  }

  private buildToggles(strategies: readonly string[]): void {
    this.toggles.replaceChildren(
      ...strategies.map((s) =>
        toggle({ value: s, text: strategyTitle(s) }, true, strategySwatch(s), (on) => {
          if (on) this.shownSet.add(s);
          else this.shownSet.delete(s);
          this.current?.charts.setShown(this.shownSet);
          this.drawn_t = Number.NaN;
        }),
      ),
    );
  }

  private frame(real_s: number): void {
    const c = this.current;
    if (c !== null) {
      const loading = gateByPositions(c.clock, this.data.positions, c.run.run_start_s);
      c.clock.tick(real_s);
      if (c.clock.t !== this.drawn_t && this.draw(c, c.clock.t)) this.drawn_t = c.clock.t;
      c.clockView.update(loading);
    }
    this.stage.render();
    if (!Number.isNaN(this.drawn_t)) document.body.dataset.ready = 'true';
  }

  /** Draw the run at time `t`; false, drawing nothing, while its positions are not loaded. */
  private draw(c: Shown, t: number): boolean {
    const { run } = c;
    if (!this.field.update(run.run_start_s + t)) return false;
    for (const [s, path] of this.lines) {
      if (!c.strategies.includes(s)) {
        path.object.visible = false;
        path.set([]);
      }
    }
    let causes = 0;
    for (const s of c.strategies) {
      const state = stateAt(run.direction.strategies[s] as StrategyRun, t);
      const path = this.lineOf(s);
      const on = this.shownSet.has(s);
      path.object.visible = on;
      this.readouts.show(run, s, state, on);
      if (!on || state.kind === 'none') {
        path.set([]);
        continue;
      }
      const style = strategyStyle(s);
      if (state.kind === 'route') {
        path.setStyle(style);
        path.set(this.placer.points(routeNodes(c.from, state.interval.route, c.to)));
        this.layDashes(s, path, `route ${state.interval.first_s}`);
        continue;
      }
      // No connection: the route held until it, dotted and dimmer, and what the engine says broke.
      path.setStyle({ color: droppedColor(style.color), dash: DOTTED });
      path.set(state.broken === null ? [] : this.placer.points(routeNodes(c.from, state.broken.route, c.to)));
      this.layDashes(s, path, `drop ${state.drop.start_s}`);
      for (const p of this.elementPoints(c, state.drop.element)) {
        if (causes < CAUSE_CAPACITY) this.causePosition.set(p, 3 * causes++);
      }
    }
    this.causePosition.needsUpdate = true;
    this.causeDots.geometry.setDrawRange(0, causes);
    c.charts.setTime(t);
    this.stage.invalidate();
    return true;
  }

  private layDashes(s: string, path: ThickPath, what: string): void {
    if (this.onLine.get(s) === what) return;
    this.onLine.set(s, what);
    path.layDashes();
  }

  /** The placer's number of a `city` drop element: one of the two ends. */
  private endOf(c: Shown, site: number): number | null {
    if (site === c.run.direction.from) return c.from;
    if (site === c.run.direction.to) return c.to;
    return null;
  }

  /** Where to put the cross of what broke: a satellite, both ends of a link, a place. */
  private elementPoints(c: Shown, e: DropElement | null): number[][] {
    if (e === null) return [];
    const p = this.placer;
    let out: (number[] | null)[];
    if (e.kind === 'satellite') out = [p.node({ kind: 'sat', sat: e.sat })];
    else if (e.kind === 'link') out = [p.node({ kind: 'sat', sat: e.a }), p.node({ kind: 'sat', sat: e.b })];
    else if (e.kind === 'city') {
      const end = this.endOf(c, e.site);
      out = [end === null ? null : p.site(end)];
    } else out = [e.site < p.siteCount ? p.site(e.site) : null];
    return out.filter((q): q is number[] => q !== null);
  }
}
