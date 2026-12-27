// Where the camera stands, for the pages that move it themselves: high above some places, or
// beside one, low, so that a path going up can be seen from the side. A look is a point the
// camera turns to and the place it stands at, in scene coordinates (Earth radii).

import { EARTH_RADIUS_KM, groundDistanceKm, latLonToScene } from './coords';

export type Vec3 = readonly [number, number, number];

export interface Look {
  target: Vec3;
  camera: Vec3;
  /** A direction that points up in the picture. */
  up: Vec3;
}

const NORTH_POLE: Vec3 = [0, 1, 0];

/** The distance from the Earth's centre at which the Earth and every satellite above it just
 * fill a square view of the camera's 32 degrees. */
export const WHOLE = 3.95;

const add = (a: Vec3, b: Vec3, f = 1): Vec3 => [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f];
const length = (a: Vec3): number => Math.hypot(...a);
const unit = (a: Vec3): Vec3 => {
  const l = length(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

export interface Place {
  lat_deg: number;
  lon_deg: number;
}

/** From above the middle of some places, `distance` Earth radii from its centre. Kept off the
 * poles, where turning the globe has no north to hold on to. */
export function above(places: readonly Place[], distance = WHOLE): Look {
  const middle = places.map((p) => latLonToScene(p.lat_deg, p.lon_deg) as Vec3).reduce((a, b) => add(a, b), [0, 0, 0]);
  const m = length(middle) < 1e-6 ? latLonToScene(places[0]?.lat_deg ?? 0, places[0]?.lon_deg ?? 0) : middle;
  const lat = Math.max(-62, Math.min(62, (Math.asin(m[1] / length(m)) * 180) / Math.PI));
  const lon = (Math.atan2(-m[2], m[0]) * 180) / Math.PI;
  return { target: [0, 0, 0], camera: latLonToScene(lat, lon, distance), up: NORTH_POLE };
}

/** How far from the middle of the view a place may be, as a tangent; the edge is at 0.29. */
const INSIDE = 0.2;

/** From above the middle of two places, as near as keeps both well inside the view. */
export function around(a: Place, b: Place): Look {
  const half = groundDistanceKm(a, b) / EARTH_RADIUS_KM / 2;
  return above([a, b], Math.max(1.9, Math.min(WHOLE, Math.cos(half) + Math.sin(half) / INSIDE)));
}

/** How high over the horizon the camera of beside() stands, in degrees. */
const SIDE_DEG = 26;

/** From beside a place, looking north along the ground, `distance` Earth radii away. Up in the
 * picture is the place's own north, tilted: with the Earth's axis for up, the sky would be at the
 * bottom south of the equator. */
export function beside(place: Place, distance = 0.8): Look {
  const up = latLonToScene(place.lat_deg, place.lon_deg) as Vec3;
  // Along the meridian: the derivative of the position with latitude.
  const lat = (place.lat_deg * Math.PI) / 180;
  const lon = (place.lon_deg * Math.PI) / 180;
  const north: Vec3 = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
  const a = (SIDE_DEG * Math.PI) / 180;
  const direction = add([-north[0] * Math.cos(a), -north[1] * Math.cos(a), -north[2] * Math.cos(a)], up, Math.sin(a));
  // A little above the ground, so the path's first piece is in the middle.
  const target: Vec3 = [up[0] * 1.03, up[1] * 1.03, up[2] * 1.03];
  return { target, camera: add(target, direction, distance), up: north };
}

/** A look `f` (0 to 1) of the way from `a` to `b`: the target in a straight line, the camera
 * around it on an arc, so it never passes through the Earth on the way to its other side. */
export function between(a: Look, b: Look, f: number): Look {
  const target = add([a.target[0] * (1 - f), a.target[1] * (1 - f), a.target[2] * (1 - f)], b.target, f);
  const da = add(a.camera, a.target, -1);
  const db = add(b.camera, b.target, -1);
  const [la, lb] = [length(da), length(db)];
  const [ua, ub] = [unit(da), unit(db)];
  const cos = Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2]));
  const angle = Math.acos(cos);
  let u: Vec3;
  if (angle < 1e-4 || Math.PI - angle < 1e-4) u = f < 0.5 && angle > 1 ? ua : ub;
  else {
    const [wa, wb] = [Math.sin((1 - f) * angle) / Math.sin(angle), Math.sin(f * angle) / Math.sin(angle)];
    u = [ua[0] * wa + ub[0] * wb, ua[1] * wa + ub[1] * wb, ua[2] * wa + ub[2] * wb];
  }
  // The two ups are never opposite: each is at most a quarter turn from the north pole's.
  const up = unit(add([a.up[0] * (1 - f), a.up[1] * (1 - f), a.up[2] * (1 - f)], b.up, f));
  return { target, camera: add(target, u, la * (1 - f) + lb * f), up };
}

/** How far apart two looks are: the distances between the cameras, the targets and the ups, added. */
export function apart(a: Look, b: Look): number {
  return length(add(a.camera, b.camera, -1)) + length(add(a.target, b.target, -1)) + length(add(a.up, b.up, -1));
}
