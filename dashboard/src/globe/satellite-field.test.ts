import { describe, expect, it } from 'vitest';
import type { CommonData } from '../data/common';
import type { DataSource } from '../data/loader';
import { PositionStore } from '../data/positions';
import { ecefArrayToScene } from './coords';
import { SatelliteField } from './satellite-field';

/** Two satellites over 0-120 s in two files of two samples; the second has no position at 120 s. */
function field(): { field: SatelliteField; data: CommonData } {
  const files: Record<string, number[]> = {
    'positions-0.bin': [7000, 0, 0, 0, 7000, 0, 0, 0, 7000, 0, 7000, 0],
    'positions-1.bin': [0, 0, 7000, 0, 7000, 0, 0, -7000, 0, NaN, NaN, NaN],
  };
  const source = {
    manifest: {
      settings: { sample_step_s: 60 },
      positions: [
        { path: 'positions-0.bin', first_sample: 0, samples: 2 },
        { path: 'positions-1.bin', first_sample: 1, samples: 2 },
      ],
    },
    bytes: (path: string) => {
      const view = new DataView(new ArrayBuffer(48));
      (files[path] ?? []).forEach((v, i) => view.setFloat32(4 * i, v, true));
      return Promise.resolve(view.buffer);
    },
  } as unknown as DataSource;
  const data = { source, positions: new PositionStore(source), satellites: { shells: ['a'], norad: [1, 2], name: ['A', 'B'], shell: [0, 0], plane: [0, 0], indexInPlane: [0, 1] }, sites: [] };
  return { field: new SatelliteField(data, new Uint32Array([0, 1])), data };
}

describe('the satellites on the globe', () => {
  it('move to the samples of whichever file holds the time, and stay while it is not loaded', async () => {
    const { field: f, data } = field();
    const scene = (km: number[]): number[] => {
      const out = new Float32Array(3);
      ecefArrayToScene(new Float32Array(km), out, 1);
      return Array.from(out);
    };
    const first = (): number[] => Array.from((f.position.array as Float32Array).subarray(0, 3));
    expect(f.update(0)).toBe(false);
    await data.positions.load(0);
    expect(f.update(0)).toBe(true);
    expect(first()).toEqual(scene([7000, 0, 0]));
    expect([f.pointCount, f.linkIndexCount]).toEqual([2, 2]);
    expect(f.update(120)).toBe(false);
    expect(first()).toEqual(scene([7000, 0, 0]));
    await data.positions.load(120);
    expect(f.update(120)).toBe(true);
    expect(first()).toEqual(scene([0, -7000, 0]));
    // The second satellite has no position in that step: neither it nor its link is drawn.
    expect([f.isDrawable(1), f.pointCount, f.linkIndexCount]).toEqual([false, 1, 0]);
  });
});
