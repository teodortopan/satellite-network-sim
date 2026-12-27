// The satellites' positions, one file per few minutes of the window (dashboard/data-format.md),
// loaded when the clock needs them instead of all at the start. A file once read is kept.

import type { DataSource } from './loader';
import type { PositionFile } from './manifest';

/** How long after a file could not be read it is asked for again, while it is still needed. */
const RETRY_MS = 5000;

/** The samples of one file: satellite after satellite, x y z in ECEF km. */
export interface PositionChunk {
  first_sample: number;
  samples: number;
  data: Float32Array;
}

interface Slot {
  file: PositionFile;
  chunk: PositionChunk | null;
  loading: Promise<PositionChunk> | null;
  /** When the last attempt failed (now()), or null. */
  failedAt: number | null;
}

export class PositionStore {
  private readonly slots: Slot[];
  private readonly step_s: number;

  constructor(
    private readonly source: DataSource,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.slots = source.manifest.positions.map((file) => ({ file, chunk: null, loading: null, failedAt: null }));
    this.step_s = source.manifest.settings.sample_step_s;
  }

  /** The file in memory that holds window time `t_s` (both its ends included), or null. */
  at(t_s: number): PositionChunk | null {
    return this.slots.find((s) => s.chunk !== null && this.holds(s, t_s))?.chunk ?? null;
  }

  /** Read the file that holds window time `t_s`, unless it is in memory. */
  load(t_s: number): Promise<PositionChunk> {
    const slot = this.slots[this.indexOf(t_s)] as Slot;
    return slot.chunk === null ? this.read(slot) : Promise.resolve(slot.chunk);
  }

  /**
   * How far a clock at window time `t_s` can go without a gap, up to `end_s`: `t_s` itself if
   * the file that holds it is not in memory. Asks for that file, and for the first missing one
   * after it (one at a time, so it is there before the clock is).
   */
  readyUntil(t_s: number, end_s: number): number {
    if (this.at(t_s) === null) {
      this.ask(this.slots[this.indexOf(t_s)] as Slot);
      return t_s;
    }
    let until = t_s;
    for (const slot of this.slots) {
      if (this.endOf(slot) <= until) continue;
      if (this.startOf(slot) >= end_s) break;
      if (slot.chunk === null) {
        this.ask(slot);
        break;
      }
      until = this.endOf(slot);
    }
    return Math.min(until, end_s);
  }

  /** The file a clock at `t_s` goes on into could not be read (it is asked for again). */
  failedAt(t_s: number): boolean {
    return (this.slots[this.indexOf(t_s)] as Slot).failedAt !== null;
  }

  private startOf(s: Slot): number {
    return s.file.first_sample * this.step_s;
  }

  private endOf(s: Slot): number {
    return (s.file.first_sample + s.file.samples - 1) * this.step_s;
  }

  private holds(s: Slot, t_s: number): boolean {
    return this.startOf(s) <= t_s && t_s <= this.endOf(s);
  }

  /** The last file that starts at or before `t_s`: where two files meet, the later one. */
  private indexOf(t_s: number): number {
    let found = -1;
    this.slots.forEach((s, i) => {
      if (this.holds(s, t_s)) found = i;
    });
    if (found < 0) throw new RangeError(`no position file holds ${t_s} s`);
    return found;
  }

  /** Read a file in the background: a failure waits in `failedAt` for the next try. */
  private ask(slot: Slot): void {
    if (slot.chunk !== null || slot.loading !== null) return;
    if (slot.failedAt !== null && this.now() - slot.failedAt < RETRY_MS) return;
    this.read(slot).catch((error: unknown) => {
      console.warn(error);
    });
  }

  private read(slot: Slot): Promise<PositionChunk> {
    slot.loading ??= this.source
      .bytes(slot.file.path)
      .then((buffer) => {
        slot.chunk = { first_sample: slot.file.first_sample, samples: slot.file.samples, data: floats(buffer) };
        slot.failedAt = null;
        return slot.chunk;
      })
      .catch((error: unknown) => {
        slot.failedAt = this.now();
        throw error;
      })
      .finally(() => {
        slot.loading = null;
      });
    return slot.loading;
  }
}

/** 32-bit floats read as little-endian whatever the machine. */
function floats(buffer: ArrayBuffer): Float32Array {
  const view = new DataView(buffer);
  const out = new Float32Array(buffer.byteLength / 4);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(4 * i, true);
  return out;
}
