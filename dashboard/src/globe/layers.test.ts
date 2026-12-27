import { expect, test } from 'vitest';
import { flatRing } from './layers';

test('a coast that crosses the date line goes on instead of jumping to the other side of the map', () => {
  expect(flatRing([[178, 10], [-179, 10], [-179, 12], [178, 12], [178, 10]])).toEqual([[178, 10], [181, 10], [181, 12], [178, 12], [178, 10]]);
});

test('a coast around a pole is closed along the pole', () => {
  const ring = flatRing([[-180, -80], [-90, -75], [0, -70], [90, -75], [180, -80]]);
  expect(ring.slice(-2)).toEqual([[180, -90], [-180, -90]]);
});
