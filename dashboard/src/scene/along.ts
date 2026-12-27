// Where the messages are on a path whose pieces take different times: evenly spaced in time,
// so they are close together and slow in a cable, and far apart and fast in space.

/** One message about every this many milliseconds of travel. */
const EVERY_MS = 2.4;

export interface Piece {
  points: readonly number[];
  ms: number;
}

/** The points (x y z) of the messages under way, `phase` steps after the first one left. */
export function alongTime(pieces: readonly Piece[], phase: number): [number, number, number][] {
  const total = pieces.reduce((sum, p) => sum + p.ms, 0);
  if (!(total > 0)) return [];
  const n = Math.max(3, Math.min(60, Math.round(total / EVERY_MS)));
  const out: [number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    let left = (((k + phase) / n) % 1) * total;
    let i = 0;
    while (i < pieces.length - 1 && left > (pieces[i] as Piece).ms) left -= (pieces[i++] as Piece).ms;
    const piece = pieces[i] as Piece;
    const at = piece.ms > 0 ? pointAt(piece.points, Math.min(1, left / piece.ms)) : null;
    if (at !== null) out.push(at);
  }
  return out;
}

/** The point a share `f` of the length along a line through points (x y z each). */
export function pointAt(points: readonly number[], f: number): [number, number, number] | null {
  const n = Math.floor(points.length / 3);
  if (n < 2) return null;
  const at = (i: number): [number, number, number] => [points[3 * i] ?? 0, points[3 * i + 1] ?? 0, points[3 * i + 2] ?? 0];
  const length: number[] = [0];
  for (let i = 1; i < n; i++) {
    const [a, b] = [at(i - 1), at(i)];
    length.push((length[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const x = f * (length[n - 1] ?? 0);
  let i = 1;
  while (i < n - 1 && (length[i] ?? 0) < x) i++;
  const [from, to] = [length[i - 1] ?? 0, length[i] ?? 0];
  const g = to > from ? (x - from) / (to - from) : 0;
  const [a, b] = [at(i - 1), at(i)];
  return [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * g];
}
