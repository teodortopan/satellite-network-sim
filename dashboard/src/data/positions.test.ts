import { describe, expect, it } from 'vitest';
import { Clock } from '../clock/clock';
import { gateByPositions, LOADING_TEXT, RETRY_TEXT } from '../clock/position-gate';
import type { DataSource } from './loader';
import { PositionStore } from './positions';

/** Three files of one satellite, samples 60 s apart: 0-180 s, 180-360 s, 360-420 s. The value
 * of a sample is its number. Files answer when the test says so. */
function setUp(): { store: PositionStore; asked: string[]; answer: (path: string, ok?: boolean) => Promise<void>; time: { now: number } } {
  const positions = [
    { path: 'positions-0.bin', first_sample: 0, samples: 4 },
    { path: 'positions-1.bin', first_sample: 3, samples: 4 },
    { path: 'positions-2.bin', first_sample: 6, samples: 2 },
  ];
  const asked: string[] = [];
  const waiting = new Map<string, { resolve: (b: ArrayBuffer) => void; reject: (e: unknown) => void }>();
  const source = {
    manifest: { positions, settings: { sample_step_s: 60 } },
    bytes: (path: string) => {
      asked.push(path);
      return new Promise<ArrayBuffer>((resolve, reject) => waiting.set(path, { resolve, reject }));
    },
  } as unknown as DataSource;
  const time = { now: 0 };
  const answer = async (path: string, ok = true): Promise<void> => {
    const file = positions.find((p) => p.path === path);
    if (file === undefined) throw new Error(path);
    const view = new DataView(new ArrayBuffer(file.samples * 12));
    for (let i = 0; i < file.samples * 3; i++) view.setFloat32(4 * i, file.first_sample + Math.floor(i / 3), true);
    if (ok) waiting.get(path)?.resolve(view.buffer);
    else waiting.get(path)?.reject(new Error('offline'));
    await new Promise((done) => setTimeout(done, 0));
  };
  return { store: new PositionStore(source, () => time.now), asked, answer, time };
}

describe('the store of positions', () => {
  it('asks for the file the clock needs, then the next, and no file after the run ends', async () => {
    const { store, asked, answer } = setUp();
    expect(store.at(0)).toBeNull();
    expect(store.readyUntil(0, 200)).toBe(0);
    expect(store.readyUntil(0, 200)).toBe(0);
    expect(asked).toEqual(['positions-0.bin']);
    await answer('positions-0.bin');
    expect(store.readyUntil(10, 200)).toBe(180);
    expect(asked).toEqual(['positions-0.bin', 'positions-1.bin']);
    await answer('positions-1.bin');
    expect(store.readyUntil(10, 200)).toBe(200);
    expect(asked).toHaveLength(2);
    // A run that ends where a file ends needs no other.
    const short = setUp();
    short.store.readyUntil(0, 180);
    await short.answer('positions-0.bin');
    expect(short.store.readyUntil(0, 180)).toBe(180);
    expect(short.asked).toEqual(['positions-0.bin']);
  });

  it('gives the file in memory at the moment where two files meet', async () => {
    const { store, answer } = setUp();
    void store.load(0);
    await answer('positions-0.bin');
    expect(store.at(180)?.first_sample).toBe(0);
    expect(store.at(180.5)).toBeNull();
    expect(Array.from(store.at(0)?.data ?? [])).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    const later = setUp();
    void later.store.load(180);
    expect(later.asked).toEqual(['positions-1.bin']);
    expect(() => store.at(421) ?? store.load(421)).toThrow(RangeError);
  });

  it('tries a file again after a failure, but not at once', async () => {
    const { store, asked, answer, time } = setUp();
    store.readyUntil(0, 420);
    await answer('positions-0.bin', false);
    expect(store.failedAt(0)).toBe(true);
    store.readyUntil(0, 420);
    expect(asked).toHaveLength(1);
    time.now = 5000;
    store.readyUntil(0, 420);
    expect(asked).toHaveLength(2);
    await answer('positions-0.bin');
    expect(store.failedAt(0)).toBe(false);
    expect(store.readyUntil(0, 420)).toBe(180);
  });
});

describe('the clock at the edge of the loaded positions', () => {
  it('waits, says why, and goes on when the next file is there', async () => {
    const { store, answer, time } = setUp();
    void store.load(100);
    await answer('positions-0.bin');
    const run_start_s = 100;
    const clock = new Clock({ duration_s: 300, speed: 60 });
    clock.play();
    expect(gateByPositions(clock, store, run_start_s)).toBeNull();
    clock.tick(5);
    expect(clock.t).toBe(80);
    expect(gateByPositions(clock, store, run_start_s)).toBe(LOADING_TEXT);
    await answer('positions-1.bin', false);
    expect(gateByPositions(clock, store, run_start_s)).toBe(RETRY_TEXT);
    time.now = 6000;
    gateByPositions(clock, store, run_start_s);
    await answer('positions-1.bin');
    expect(gateByPositions(clock, store, run_start_s)).toBeNull();
    clock.tick(1);
    expect(clock.t).toBe(140);
    // Moved by hand to a time not loaded: said even while paused.
    clock.pause();
    clock.seek(290);
    expect(gateByPositions(clock, store, run_start_s)).toBe(LOADING_TEXT);
  });
});
