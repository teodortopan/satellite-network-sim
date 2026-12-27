import { describe, expect, it } from 'vitest';
import { Check, DataError } from '../data/check';
import { parseEngine, runBlock } from './settings';

const ARGUMENTS = ['--snapshot', '{snapshot}', '--ground', '{ground}', '--cities', '{cities}', '--start', '{start_utc}', '--duration-s', '{duration_s}', '--strategies', '{strategies}', '--legs-out', '{legs}', '--drops-out', '{drops}'];
const SETTINGS = { pattern: 'three', replan_s: 15, planner: 'start', backup: 'on', step_s: 1, plan_time_utc: '2026-11-18T21:15:00', roles: 'study' };

function manifest(): { engine: Record<string, unknown> } {
  return {
    engine: {
      program: { js: 'engine/satsim-routing.js', wasm: 'engine/satsim-routing.wasm' },
      snapshot: ['engine/snapshot/gp.json'],
      ground: ['engine/ground/gateways.json'],
      settings: { model: 'best-case', ...SETTINGS },
      strategies: ['lowest-delay'],
      window: { start_utc: '2026-11-18T21:30:30', duration_s: 420 },
      arguments: ARGUMENTS,
      customer: { settings: { model: 'realistic', ...SETTINGS, serving: 'highest-elevation' }, strategies: ['lowest-delay'], arguments: ['--model', 'realistic', ...ARGUMENTS] },
    },
  };
}

function problem(value: unknown): string {
  try {
    parseEngine(value, new Check('manifest.json'));
  } catch (error) {
    if (error instanceof DataError) return error.problem;
    throw error;
  }
  return 'accepted';
}

describe('the manifest engine block', () => {
  it('read a good block', () => {
    const engine = parseEngine(manifest(), new Check('manifest.json'));
    expect(engine.program.wasm).toBe('engine/satsim-routing.wasm');
    expect(engine.window).toEqual({ start_utc: '2026-11-18T21:30:30', duration_s: 420 });
    expect(engine.settings.replan_s).toBe(15);
    expect(engine.customer.settings.serving).toBe('highest-elevation');
    expect(runBlock(engine, 'realistic').arguments[1]).toBe('realistic');
    expect(runBlock(engine, 'best-case').arguments[1]).toBe('{snapshot}');
  });

  it('refuse a customer part that is missing, wrong or of the other model', () => {
    const customer = (m: { engine: Record<string, unknown> }): Record<string, unknown> => m.engine.customer as Record<string, unknown>;
    const none = manifest();
    delete none.engine.customer;
    expect(problem(none)).toBe('engine.customer is missing');
    const model = manifest();
    customer(model).settings = model.engine.settings;
    expect(problem(model)).toMatch(/^engine\.customer\.settings\.model /);
    const serving = manifest();
    delete (customer(serving).settings as Record<string, unknown>).serving;
    expect(problem(serving)).toBe('engine.customer.settings.serving is missing');
    const legs = manifest();
    customer(legs).arguments = ARGUMENTS.filter((x) => x !== '{legs}');
    expect(problem(legs)).toBe('engine.customer.arguments should hold {legs} once, not 0 times');
  });

  it('refuse a missing block, field or placeholder', () => {
    expect(problem({})).toBe('engine is missing');
    const noStep = manifest();
    delete (noStep.engine.settings as Record<string, unknown>).step_s;
    expect(problem(noStep)).toBe('engine.settings.step_s is missing');
    const noDrops = manifest();
    noDrops.engine.arguments = (noDrops.engine.arguments as string[]).slice(0, -1);
    expect(problem(noDrops)).toBe('engine.arguments should hold {drops} once, not 0 times');
    const twice = manifest();
    twice.engine.arguments = [...(twice.engine.arguments as string[]), '{cities}'];
    expect(problem(twice)).toBe('engine.arguments should hold {cities} once, not 2 times');
    const empty = manifest();
    empty.engine.strategies = [];
    expect(problem(empty)).toBe('engine.strategies is empty');
  });
});
