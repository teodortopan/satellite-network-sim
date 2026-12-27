// The manifest's `engine` block (dashboard/data-format.md "The engine"): where the routing
// program in WebAssembly and its inputs are, and the settings of the route story it runs with.

import type { Check, JsonObject } from '../data/check';

/** What a run fills into the argument list; every one must appear exactly once. */
export const PLACEHOLDERS = [
  '{snapshot}',
  '{ground}',
  '{cities}',
  '{start_utc}',
  '{duration_s}',
  '{strategies}',
  '{drops}',
  '{legs}',
] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** Which path a run follows: dish to dish at each place's best, or what a customer gets. */
export type EngineModel = 'best-case' | 'realistic';

export interface EngineSettings {
  model: string;
  pattern: string;
  replan_s: number;
  planner: string;
  backup: string;
  step_s: number;
  plan_time_utc: string;
  roles: string;
}

/** One kind of run between two chosen points. */
export interface EngineRunBlock {
  settings: EngineSettings;
  strategies: string[];
  /** The routing program's arguments, with the placeholders for what a run chooses. */
  arguments: string[];
}

/** The block's own settings, strategies and arguments are the best case's. */
export interface EngineManifest extends EngineRunBlock {
  /** Paths in the export of the ES module and the WebAssembly binary. */
  program: { js: string; wasm: string };
  /** Paths in the export of the snapshot's and the ground data's files, as the program reads them. */
  snapshot: string[];
  ground: string[];
  /** A run must lie inside it: the position window. */
  window: { start_utc: string; duration_s: number };
  /** What a customer gets: the realistic model. */
  customer: EngineRunBlock & { settings: EngineSettings & { serving: string } };
}

/** The part of the block a run in `model` uses. */
export function runBlock(engine: EngineManifest, model: EngineModel): EngineRunBlock {
  return model === 'realistic' ? engine.customer : engine;
}

/** The `engine` field of manifest.json's root object. */
export function parseEngine(manifestRoot: unknown, c: Check): EngineManifest {
  const root = c.object(manifestRoot, '');
  const e = c.object(c.field(root, 'engine', ''), 'engine');
  const get = (o: JsonObject, key: string, path: string): unknown => c.field(o, key, path);
  const str = (o: JsonObject, key: string, path: string): string =>
    c.string(get(o, key, path), `${path}.${key}`);
  const texts = (o: JsonObject, key: string, path: string): string[] => {
    const list = c.list(get(o, key, path), `${path}.${key}`, (v, p) => c.string(v, p));
    if (list.length === 0) c.fail(`${path}.${key}`, 'is empty');
    return list;
  };
  const block = (o: JsonObject, path: string, model: EngineModel): EngineRunBlock => {
    const at = `${path}.settings`;
    const s = c.object(get(o, 'settings', path), at);
    const settings = {
      model: c.oneOf(get(s, 'model', at), [model] as const, `${at}.model`),
      pattern: str(s, 'pattern', at),
      replan_s: c.number(get(s, 'replan_s', at), `${at}.replan_s`),
      planner: str(s, 'planner', at),
      backup: str(s, 'backup', at),
      step_s: c.integer(get(s, 'step_s', at), `${at}.step_s`),
      plan_time_utc: str(s, 'plan_time_utc', at),
      roles: str(s, 'roles', at),
    };
    if (settings.step_s <= 0) c.fail(`${at}.step_s`, 'should be positive');
    const args = texts(o, 'arguments', path);
    for (const placeholder of PLACEHOLDERS) {
      const n = args.filter((a) => a === placeholder).length;
      if (n !== 1) c.fail(`${path}.arguments`, `should hold ${placeholder} once, not ${n} times`);
    }
    return { settings, strategies: texts(o, 'strategies', path), arguments: args };
  };

  const p = c.object(get(e, 'program', 'engine'), 'engine.program');
  const own = block(e, 'engine', 'best-case');
  const w = c.object(get(e, 'window', 'engine'), 'engine.window');
  const window = {
    start_utc: str(w, 'start_utc', 'engine.window'),
    duration_s: c.integer(get(w, 'duration_s', 'engine.window'), 'engine.window.duration_s'),
  };
  if (window.duration_s < 0) c.fail('engine.window.duration_s', 'should not be negative');
  const co = c.object(get(e, 'customer', 'engine'), 'engine.customer');
  const customer = block(co, 'engine.customer', 'realistic');
  const serving = str(c.object(co.settings, 'engine.customer.settings'), 'serving', 'engine.customer.settings');
  return {
    ...own,
    program: { js: str(p, 'js', 'engine.program'), wasm: str(p, 'wasm', 'engine.program') },
    snapshot: texts(e, 'snapshot', 'engine'),
    ground: texts(e, 'ground', 'engine'),
    window,
    customer: { ...customer, settings: { ...customer.settings, serving } },
  };
}
