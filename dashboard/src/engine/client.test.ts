import { describe, expect, it } from 'vitest';
import type { DataSource } from '../data/loader';
import { EngineClient, EngineFailure, type EngineRun } from './client';
import type { FromWorker, ToWorker } from './protocol';

// The client with a stand-in worker: what it sends, and what it makes of each answer. The
// WebAssembly file is the smallest there is (the magic number and version).
const WASM = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]).buffer;
const SOURCE = {
  manifest: { files: [], engine: { program: { js: 'p.js', wasm: 'p.wasm' }, snapshot: [], ground: [] } },
  bytes: (path: string) => Promise.resolve(path === 'p.wasm' ? WASM : new ArrayBuffer(0)),
} as unknown as DataSource;

const REQUEST: EngineRun = {
  from: { name: 'A', lat_deg: 0, lon_deg: 0, country_code: 'IS' },
  to: { name: 'B', lat_deg: 1, lon_deg: 1 },
  start_utc: '2026-11-18T21:30:30',
  duration_s: 4,
  strategies: ['lowest-delay'],
};

/** A client whose worker answers a run with `answers` (given the run's id); and what it was sent. */
function clientAnswering(answers: (id: number) => FromWorker[]): { client: EngineClient; sent: ToWorker[] } {
  const sent: ToWorker[] = [];
  const listeners: ((event: { data: FromWorker }) => void)[] = [];
  const worker = {
    addEventListener: (type: string, listener: (event: { data: FromWorker }) => void) => {
      if (type === 'message') listeners.push(listener);
    },
    postMessage: (message: ToWorker) => {
      sent.push(message);
      if (message.type === 'run') for (const data of answers(message.id)) for (const l of listeners) l({ data });
    },
    terminate: () => undefined,
  };
  return { client: new EngineClient(SOURCE, () => worker as unknown as Worker), sent };
}

describe('the engine client', () => {
  it('asks for the model of the request, the best case by default', async () => {
    const { client, sent } = clientAnswering((id) => [{ type: 'error', id, kind: 'failed', message: 'x' }]);
    for (const extra of [{}, { model: 'realistic' as const }]) {
      await expect(client.run({ ...REQUEST, ...extra }, { onProgress: () => undefined })).rejects.toThrow('x');
    }
    expect(sent.flatMap((m) => (m.type === 'run' ? [m.model] : []))).toEqual(['best-case', 'realistic']);
  });

  it('hands over the legs with the rows, and the result', async () => {
    const result = { routesCsv: 'r', legsCsv: 'l' };
    const { client } = clientAnswering((id) => [
      { type: 'rows', id, routesCsv: 'r', steps: 1, legsCsv: 'l' },
      { type: 'result', id, result } as unknown as FromWorker,
    ]);
    const rows: unknown[] = [];
    expect(await client.run(REQUEST, { onProgress: () => undefined, onRows: (...x) => rows.push(x) })).toBe(result);
    expect(rows).toEqual([['r', 1, 'l']]);
  });

  it('fails with kind no-service and the place when a place has no exit point', async () => {
    const { client } = clientAnswering((id) => [{ type: 'error', id, kind: 'no-service', message: 'Tehran: no address' }]);
    const error: unknown = await client.run(REQUEST, { onProgress: () => undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineFailure);
    expect(error).toMatchObject({ kind: 'no-service', message: 'Tehran: no address' });
  });
});
