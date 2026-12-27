// "Show me the data" on the landing page: the route on screen in numbers, second by second,
// under each rule the browser can work out, with the clock, the settings and what was assumed.
// The run's own clock drives both this panel and the globe beside it.

import { ClockView } from '../clock/clock-view';
import { gateByPositions } from '../clock/position-gate';
import { DelayCharts } from '../stories/route/chart';
import type { Direction, StrategyRun } from '../stories/route/data';
import { Readouts } from '../stories/route/readouts';
import { STRATEGY_NOTES, STRATEGY_TITLES, strategySwatch, strategyTitle } from '../stories/route/rules';
import { stateAt } from '../stories/route/state';
import { summaryTable } from '../stories/route/table';
import type { TourContext } from '../tour/step';
import type { Run } from '../trip/journey';
import { windowWords } from '../trip/state';
import { frameLoop, segmented } from '../ui/controls';
import { fullPage, section, type DrawerContent } from '../ui/drawer';
import { legendList } from '../ui/intro';
import { patternWords } from '../ui/words';

export function homeData(context: TourContext): DrawerContent {
  return { title: 'This route in numbers', build: (body) => build(body, context) };
}

function build(body: HTMLElement, { journey, data }: TourContext): () => void {
  const { strategies } = journey;
  const note = document.createElement('p');
  note.className = 'run-note';
  const directions = document.createElement('div');
  const clockHost = document.createElement('div');
  clockHost.className = 'clock-dock';
  const readouts = new Readouts(data);
  const charts = document.createElement('div');
  const tableHost = document.createElement('div');
  tableHost.className = 'drawer-table panel';
  const engine = data.source.manifest.engine.settings;
  body.append(
    note,
    directions,
    clockHost,
    section('Right now, under each rule', readouts.element),
    section('Travel time, second by second', 'How long a message takes, one way. Grey hatching: no connection. Small ticks at the bottom: the path changed. Click a chart to move the clock there.', charts),
    section('These minutes in numbers', tableHost),
    section(
      'Settings',
      legendList(
        strategies.map((s) => [strategySwatch(s), `${strategyTitle(s)}: ${STRATEGY_NOTES[s] ?? ''}`] as const),
        'legend-list',
      ),
      `New paths are chosen every ${engine.replan_s} seconds, and only from links that will last until the next choice. The first screen follows “${strategyTitle('lowest-delay')}”. In the layout of the lasers, ${patternWords(engine.pattern)}.`,
    ),
    section(
      'What we had to assume',
      'Whoever chooses the paths knows exactly where each satellite will be. Real orbits are predicted very well, but not perfectly.',
      'There is a dish at both places, and the whole trip stays in space. “Why this path?” shows how a home customer’s message goes instead.',
      'Travel time is the time light takes along the path. Time inside satellites and dishes, and waiting behind other messages, is left out.',
      `The satellites are where they really were: ${windowWords(journey.run.start_utc, journey.run.duration_s)}.`,
    ),
    fullPage('route', 'The full page: six pairs of cities over two hours, and a fourth rule'),
  );

  let shown: { run: Run; direction: Direction; clockView: ClockView; charts: DelayCharts } | null = null;
  const show = (): void => {
    const { run, clock } = journey;
    const direction = run.directions[0] as Direction;
    const fresh = shown === null || shown.run.trip.from !== run.trip.from || shown.run.start_utc !== run.start_utc || shown.run.origin !== run.origin;
    note.textContent =
      run.knownUntil_s !== null
        ? 'Your browser is still working this out: the first part plays while the rest is on its way.'
        : run.origin === 'saved'
          ? 'This first route was worked out in advance, with the same program and settings. Choose other places on the first screen and your browser works yours out.'
          : 'Worked out just now in your browser, by the simulator’s own program.';
    if (fresh) {
      shown?.clockView.dispose();
      shown?.charts.dispose();
      const { from, to } = run.trip;
      const ways = segmented('Direction', [{ value: '0', text: `${from.name} to ${to.name}` }, ...(run.directions.length > 1 ? [{ value: '1', text: `${to.name} to ${from.name}` }] : [])], (i) => {
        if (i === 1) journey.swap();
      });
      ways.select(0);
      directions.replaceChildren(ways.element);
      const clockView = new ClockView(clock, { marks: [], spans: [], holdLabel: '' });
      clockHost.replaceChildren(clockView.element);
      const delays = new DelayCharts(strategies, direction, run.duration_s, STRATEGY_TITLES, (t) => clock.seek(t));
      charts.replaceChildren(delays.element);
      readouts.build({ direction, ...run.trip }, strategies);
      shown = { run, direction, clockView, charts: delays };
    } else if (shown !== null && shown.direction !== direction) {
      shown.charts.update(direction);
      readouts.hold({ direction, ...run.trip });
      shown = { ...shown, run, direction };
    }
    if (strategies.every((s) => direction.strategies[s]?.summary !== null)) tableHost.replaceChildren(summaryTable(strategies, STRATEGY_TITLES, direction));
    else {
      const pending = document.createElement('p');
      pending.className = 'table-pending';
      pending.textContent = 'These numbers come when the whole run is worked out.';
      tableHost.replaceChildren(pending);
    }
  };
  show();
  const stopListening = journey.onChange(show);
  let drawn = '';
  const stopFrames = frameLoop(() => {
    if (shown === null) return;
    const { run, clock } = journey;
    const loading = gateByPositions(clock, data.positions, run.run_start_s);
    shown.clockView.update(loading ?? (clock.playing && clock.t >= clock.knownUntil ? 'working out the next minutes…' : null));
    const key = `${clock.t}`;
    if (key === drawn && shown.direction === run.directions[0]) return;
    drawn = key;
    shown.charts.setTime(clock.t);
    for (const s of strategies) readouts.show({ direction: shown.direction, ...run.trip }, s, stateAt(shown.direction.strategies[s] as StrategyRun, clock.t), true);
  });
  return () => {
    stopListening();
    stopFrames();
    readouts.dispose();
    shown?.clockView.dispose();
    shown?.charts.dispose();
  };
}
