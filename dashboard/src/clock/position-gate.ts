// Holds a story's clock at the edge of what has been loaded: the clock plays only as far as
// the satellites' positions are in memory, and says so while it waits.

import type { PositionStore } from '../data/positions';
import type { Clock } from './clock';

export const LOADING_TEXT = 'loading the satellites’ positions…';
export const RETRY_TEXT = 'could not load the satellites’ positions; trying again…';

/**
 * Set how far `clock` (story time, the run starting at window time `run_start_s`) may play
 * now, asking for the files it will need. Returns what to tell the visitor when the positions
 * at the clock's own time are missing or it has caught up with them, or null.
 */
export function gateByPositions(clock: Clock, positions: PositionStore, run_start_s: number): string | null {
  const t = run_start_s + clock.t;
  const end = run_start_s + clock.duration_s;
  const ready = positions.readyUntil(t, end);
  clock.playUntil = ready - run_start_s;
  const missing = positions.at(t) === null;
  if (!missing && !(clock.playing && ready <= t && t < end)) return null;
  return positions.failedAt(t) ? RETRY_TEXT : LOADING_TEXT;
}
