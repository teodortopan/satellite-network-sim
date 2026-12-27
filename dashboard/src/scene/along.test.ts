import { expect, test } from 'vitest';
import { alongTime, pointAt } from './along';

test('a point a share of the way along a bent line', () => {
  const line = [0, 0, 0, 3, 0, 0, 3, 1, 0];
  expect(pointAt(line, 0)).toEqual([0, 0, 0]);
  expect(pointAt(line, 0.5)).toEqual([2, 0, 0]);
  expect(pointAt(line, 1)).toEqual([3, 1, 0]);
  expect(pointAt([1, 2, 3], 0.5)).toBeNull();
});

test('messages are spread by time: the slow piece holds most of them', () => {
  const pieces = [
    { points: [0, 0, 0, 10, 0, 0], ms: 12 },
    { points: [10, 0, 0, 11, 0, 0], ms: 36 },
  ];
  const at = alongTime(pieces, 0);
  expect(at).toHaveLength(20);
  expect(at.filter(([x]) => x > 10).length).toBeGreaterThan(13);
  // One whole step on, every message is where the next one was.
  const next = alongTime(pieces, 1);
  at.slice(1).forEach((p, i) => expect(next[i]?.[0]).toBeCloseTo(p[0], 9));
});

test('a path without a time has no messages', () => {
  expect(alongTime([], 0)).toEqual([]);
  expect(alongTime([{ points: [0, 0, 0, 1, 0, 0], ms: 0 }], 0)).toEqual([]);
});
