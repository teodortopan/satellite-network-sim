import { afterEach, expect, test, vi } from 'vitest';
import { frameLoop } from './controls';

afterEach(() => vi.unstubAllGlobals());

// A browser may stamp the first frame a moment before the call that asked for it; a clock at
// its start then went below zero, where there are no satellite positions, and the page stopped.
test('time never runs backwards on the first frame, and never jumps after a pause', () => {
  let callback: (now: number) => void = () => undefined;
  vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => {
    callback = f;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('performance', { now: () => 1000 });
  const seen: number[] = [];
  frameLoop((s) => seen.push(s));
  for (const now of [982, 1000, 1016, 9000]) callback(now);
  expect(seen).toEqual([0, 0.018, 0.016, 0.25]);
});
