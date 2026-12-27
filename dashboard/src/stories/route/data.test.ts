import { describe, expect, it } from 'vitest';
import { Check, DataError } from '../../data/check';
import { parseDirectionFile, parseRouteIndex, parseRouteStory } from './data';
import { customerJson, legsJson, SITES, storyJson } from './fixture';

const parse = (value: unknown): ReturnType<typeof parseRouteStory> =>
  parseRouteStory(value, new Check('story-route.json'), 4, SITES, 420);

function problem(value: unknown): string {
  try {
    parse(value);
  } catch (error) {
    if (error instanceof DataError) return error.problem;
    throw error;
  }
  return 'accepted';
}

type Run = Record<string, unknown>;
const run = (s: Record<string, unknown>): Run =>
  ((s.directions as Record<string, unknown>[])[0]?.strategies as Record<string, Run>)['lowest-delay'] as Run;

describe('story-route.json checks', () => {
  it('read a good file', () => {
    const story = parse(storyJson());
    const r = story.directions[0]?.strategies['lowest-delay'];
    expect(r?.intervals[1]).toEqual({ first_s: 5, last_s: 9, route: [1, 2], gateway: null });
    expect(r?.drops[0]).toEqual({ start_s: 10, length_s: 5, cause: 'ground_link_lost', element: { kind: 'satellite', sat: 2 } });
    expect(r?.summary?.changes).toBe(1);
    expect(r?.delay_ms[12]).toBeNull();
  });

  it('read the legs, the straight line and the exit', () => {
    const best = parse(storyJson()).directions[0];
    expect(best?.straight).toEqual({ km: 5570, light_ms: 18.58, cable_ms: 36.79 });
    expect(best?.exit).toBeNull();
    expect(best?.strategies['lowest-delay']?.legs).toEqual(legsJson());
    const customer = parse(customerJson()).directions[0];
    expect(customer?.exit).toBe(3);
    const legs = customer?.strategies['lowest-delay']?.legs;
    expect(legs?.cable_to_exit_km?.[0]).toBe(650);
    expect(legs?.cable_from_exit_ms?.[12]).toBeNull();
    expect(legs?.cable_from_exit_ms?.[20]).toBe(0.1);
  });

  it('read a run without legs, but not one that does not say so', () => {
    const story = storyJson();
    run(story).legs = null;
    expect(parse(story).directions[0]?.strategies['lowest-delay']?.legs).toBeNull();
    delete run(story).legs;
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.legs is missing');
  });

  it('refuse legs that do not fit the steps, the routes or the exit', () => {
    const legs = (s: Record<string, unknown>): Record<string, unknown[]> => run(s).legs as Record<string, unknown[]>;
    const at = 'directions[0].strategies.lowest-delay.legs';
    const short = storyJson();
    legs(short).down_ms?.pop();
    expect(problem(short)).toBe(`${at}.down_ms should have 21 items but has 20`);
    const hole = storyJson();
    (legs(hole).up_km as unknown[])[3] = null;
    expect(problem(hole)).toBe(`${at}.up_km[3] is null at a step with a route`);
    const extra = storyJson();
    (legs(extra).last_height_km as unknown[])[12] = 470;
    expect(problem(extra)).toBe(`${at}.last_height_km[12] should be null at a step without a route`);
    const cable = storyJson();
    legs(cable).cable_to_exit_ms = legs(cable).up_ms as unknown[];
    expect(problem(cable)).toBe(`${at}.cable_to_exit_ms should be null in a direction without an exit`);
    const none = customerJson();
    (run(none).legs as Record<string, unknown>).cable_from_exit_km = null;
    expect(problem(none)).toBe(`${at}.cable_from_exit_km should be a list`);
    const exit = customerJson();
    ((exit.directions as Record<string, unknown>[])[0] as Record<string, unknown>).exit = 2;
    expect(problem(exit)).toBe('directions[0].exit is site 2, a gateway, not a pop');
  });

  it('refuse a missing field', () => {
    const story = storyJson();
    delete (run(story).summary as Record<string, unknown>).delay_median_ms;
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.summary.delay_median_ms is missing');
  });

  it('refuse a missing strategy', () => {
    const story = storyJson();
    (story.settings as Record<string, unknown>).strategies = ['lowest-delay', 'longest-lived'];
    expect(problem(story)).toBe('directions[0].strategies.longest-lived is missing');
  });

  it('refuse a wrong type', () => {
    const story = storyJson();
    (run(story).delay_ms as unknown[])[3] = '20.1';
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.delay_ms[3] should be a number');
  });

  it('refuse a satellite index out of range in a route', () => {
    const story = storyJson();
    (run(story).intervals as unknown[][])[0] = [0, 4, [0, 4], null];
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.intervals[0][2][1] is 4, but there are only 4 satellites (indices 0 to 3)');
  });

  it('refuse a satellite index out of range in a drop', () => {
    const story = storyJson();
    run(story).drops = [[10, 5, 'ground_link_lost', ['satellite', 7]]];
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.drops[0][3][1] is 7, but there are only 4 satellites (indices 0 to 3)');
  });

  it('refuse a city that is not a city', () => {
    const story = storyJson();
    (story.directions as Record<string, unknown>[])[0] = { ...(story.directions as Record<string, unknown>[])[0], to: 2 };
    expect(problem(story)).toBe('directions[0].to is site 2, a gateway, not a city');
  });

  it('refuse intervals out of order or past the run', () => {
    const story = storyJson();
    (run(story).intervals as unknown[][])[1] = [3, 9, [1, 2], null];
    expect(problem(story)).toMatch(/^directions\[0\]\.strategies\.lowest-delay\.intervals\[1\] should start at step 5 or later/);
    const late = storyJson();
    (run(late).intervals as unknown[][])[2] = [15, 21, [2, 3], null];
    expect(problem(late)).toMatch(/intervals\[2\] should start at step 10 or later, end at or after its start and before step 21/);
  });

  it('refuse a delay list of the wrong length and overlapping drops', () => {
    const story = storyJson();
    (run(story).delay_ms as unknown[]).pop();
    expect(problem(story)).toBe('directions[0].strategies.lowest-delay.delay_ms should have 21 items but has 20');
    const drops = storyJson();
    run(drops).drops = [[10, 5, 'no_path', null], [12, 1, 'no_path', null]];
    expect(problem(drops)).toMatch(/drops\[1\] should start at 15 s or later/);
  });

  it('refuse a run outside the position window', () => {
    const story = storyJson();
    story.run_start_s = 410;
    expect(problem(story)).toMatch(/outside the position window/);
  });

  const indexJson = (): Record<string, unknown> => ({ ...storyJson(), directions: [{ from: 0, to: 1, file: 'story-route-0.json' }] });
  const directionJson = (): Record<string, unknown> => (storyJson().directions as Record<string, unknown>[])[0] as Record<string, unknown>;
  const fromFiles = (index: unknown, direction: unknown): ReturnType<typeof parseDirectionFile> => {
    const story = parseRouteIndex(index, new Check('story-route.json'), SITES, 420);
    return parseDirectionFile(direction, new Check('story-route-0.json'), story, story.directions[0] as { from: number; to: number; file: string }, 4, SITES);
  };

  it('read a direction from its own file as from the whole story', () => {
    expect(fromFiles(indexJson(), directionJson())).toEqual(parse(storyJson()).directions[0]);
  });

  it('refuse the file of another direction, and a direction file that is wrong', () => {
    const swapped = { ...directionJson(), from: 1, to: 0 };
    expect(() => fromFiles(indexJson(), swapped)).toThrow(/story-route.json says 0 and 1/);
    const short = directionJson();
    ((short.strategies as Record<string, Run>)['lowest-delay'] as { delay_ms: unknown[] }).delay_ms.pop();
    expect(() => fromFiles(indexJson(), short)).toThrow(/strategies\.lowest-delay\.delay_ms/);
  });
});
