import { expect, test } from 'vitest';
import { latLonToScene } from './coords';
import { above, apart, around, beside, between, WHOLE, type Vec3 } from './look';

const length = (a: Vec3): number => Math.hypot(...a);
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test('from above two places the camera stands over their middle', () => {
  const look = above([{ lat_deg: 0, lon_deg: -20 }, { lat_deg: 0, lon_deg: 40 }], 3);
  latLonToScene(0, 10, 3).forEach((v, i) => expect(look.camera[i]).toBeCloseTo(v, 9));
  expect(look.target).toEqual([0, 0, 0]);
});

test('it keeps off the poles, and has an answer for two places opposite each other', () => {
  const pole = above([{ lat_deg: 89, lon_deg: 20 }]);
  expect(Math.asin(pole.camera[1] / WHOLE) * (180 / Math.PI)).toBeCloseTo(62, 6);
  for (const v of above([{ lat_deg: 10, lon_deg: 0 }, { lat_deg: -10, lon_deg: 180 }]).camera) expect(Number.isFinite(v)).toBe(true);
});

test('two places near or far are both in the picture', () => {
  for (const b of [{ lat_deg: 51.5, lon_deg: -0.1 }, { lat_deg: 40.4, lon_deg: -3.7 }, { lat_deg: -3.7, lon_deg: -38.5 }]) {
    const a = { lat_deg: 64.1, lon_deg: -21.9 };
    const { camera } = around(a, b);
    for (const p of [a, b]) {
      const at = latLonToScene(p.lat_deg, p.lon_deg);
      const d = length(camera);
      const depth = (at[0] * camera[0] + at[1] * camera[1] + at[2] * camera[2]) / d;
      // In front of the Earth's edge, and inside the camera's 16 degrees to each side.
      expect(depth).toBeGreaterThan(1 / d);
      expect(Math.sqrt(1 - depth ** 2) / (d - depth)).toBeLessThan(0.25);
    }
  }
});

test('from beside a place, north or south, the camera is above the ground and the sky is at the top', () => {
  // The fault: beside Lima the camera looked south with the north up, so the sky was below.
  for (const place of [{ lat_deg: 64, lon_deg: -22 }, { lat_deg: 40, lon_deg: -74 }, { lat_deg: 0, lon_deg: 10 }, { lat_deg: -12, lon_deg: -77 }, { lat_deg: -45, lon_deg: 170 }]) {
    const { camera, target, up } = beside(place, 0.8);
    expect(length(camera)).toBeGreaterThan(1.1);
    const view: Vec3 = [target[0] - camera[0], target[1] - camera[1], target[2] - camera[2]];
    expect(length(view)).toBeCloseTo(0.8, 9);
    // The picture's upward direction: `up` without its part along the line of sight.
    const along = dot(up, view) / dot(view, view);
    const upward: Vec3 = [up[0] - along * view[0], up[1] - along * view[1], up[2] - along * view[2]];
    expect(dot(upward, target) / length(upward) / length(target), `the sky over ${place.lat_deg}`).toBeGreaterThan(0.8);
  }
});

test('on the way from one look to the other the camera goes round the Earth, not through it', () => {
  const [a, b] = [above([{ lat_deg: 10, lon_deg: 0 }]), above([{ lat_deg: 0, lon_deg: 175 }])];
  expect(apart(between(a, b, 0), a)).toBeCloseTo(0, 9);
  expect(apart(between(a, b, 1), b)).toBeCloseTo(0, 9);
  for (let f = 0; f <= 1; f += 0.05) expect(length(between(a, b, f).camera)).toBeGreaterThan(3.9);
});
