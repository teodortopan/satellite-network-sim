import { describe, expect, it } from 'vitest';
import type { DataSource } from '../data/loader';
import { EngineClient, EngineFailure, type EngineRun } from './client';
import type { FromWorker, ToWorker } from './protocol';

/** Node's own, which runs these tests; the page's types do not know it. */
declare const process: Record<'on' | 'off', (event: 'unhandledRejection', listener: (reason: unknown) => void) => void>;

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

  it('replaces a run whose files are still downloading without an uncaught error', async () => {
    // The fault: during the download nobody listened to the run's promise yet, so a second
    // choice in that time was reported by the browser as an error nobody caught.
    let arrive = (): void => undefined;
    const arrived = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const slow = { manifest: SOURCE.manifest, bytes: (path: string) => arrived.then(() => SOURCE.bytes(path)) } as unknown as DataSource;
    const uncaught: unknown[] = [];
    const listen = (reason: unknown): void => {
      uncaught.push(reason);
    };
    process.on('unhandledRejection', listen);
    try {
      const client = new EngineClient(slow);
      const first = client.run(REQUEST, { onProgress: () => undefined });
      client.cancel();
      // Uncaught errors are reported once the work at hand is done.
      await new Promise((resolve) => setTimeout(resolve, 20));
      arrive();
      await expect(first).rejects.toMatchObject({ kind: 'cancelled' });
    } finally {
      process.off('unhandledRejection', listen);
    }
    expect(uncaught).toEqual([]);
  });

  it('fails with kind no-service and the place when a place has no exit point', async () => {
    const { client } = clientAnswering((id) => [{ type: 'error', id, kind: 'no-service', message: 'Tehran: no address' }]);
    const error: unknown = await client.run(REQUEST, { onProgress: () => undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineFailure);
    expect(error).toMatchObject({ kind: 'no-service', message: 'Tehran: no address' });
  });
});
