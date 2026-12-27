// The strokes the landing page and the tours share: the active path in the accent colour, the
// rest of it light grey, a path that is not in use dashed, a broken thing as a white cross.

import type { Pen, Stroke } from '../scene/scene';
import { ACCENT, DOTTED } from '../theme';
import type { DrawnPart, PartKind } from '../trip/path';

export const HOT: Stroke = { color: ACCENT, width: 3.5 };
export const CALM: Stroke = { color: '#c8c8c8', width: 1.6 };
/** A path that is not in use: the one before, or one to compare with. */
export const QUIET: Stroke = { color: '#c8c8c8', width: 1.6, dash: [5, 6] };
/** A path whose messages are lost. */
export const LOST: Stroke = { color: ACCENT, width: 3.5, dash: [9, 7] };
/** A path that broke. */
export const BROKEN: Stroke = { color: '#c8c8c8', width: 2.5, dash: DOTTED };

export const SATELLITE_SIZE = 9;
export const PLACE_SIZE = 10;

/** One trip: `active` names the parts the words are about. `key` changes with the path. */
export function drawTrip(pen: Pen, key: string, parts: readonly DrawnPart[], active: readonly PartKind[]): void {
  parts.forEach((p, i) => pen.line(`${key}/${i}`, p.points, active.includes(p.kind) ? HOT : CALM));
  // The satellites are the ends of the way up and the points in between.
  const lasers = parts.find((p) => p.kind === 'lasers');
  const up = parts.find((p) => p.kind === 'up');
  satelliteMarks(pen, lasers?.points ?? up?.points.slice(-3) ?? []);
  pen.messages(parts);
}

export function satelliteMarks(pen: Pen, points: readonly number[], color = ACCENT): void {
  for (let i = 0; i + 2 < points.length; i += 3) pen.mark(points.slice(i, i + 3), 'disc', color, SATELLITE_SIZE);
}

/** A place on the ground with its name. */
export function place(pen: Pen, at: readonly number[], name: string, below = true): void {
  pen.mark(at, 'disc', '#ffffff', PLACE_SIZE);
  pen.label(at, name, below);
}

export function broken(pen: Pen, at: readonly number[], name = 'Broken'): void {
  pen.mark(at, 'cross', '#ffffff', 20);
  pen.label(at, name);
}
