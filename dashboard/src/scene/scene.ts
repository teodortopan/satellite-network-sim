// The globe of the landing page and the tours: one large globe, the satellites, and whatever
// the page draws on it this moment (lines, marks, names, moving dots). A page hands draw() a
// function that paints the picture for one instant with a Pen; everything not painted again is
// gone. The camera glides from one look to the next unless the visitor's device asks for less
// motion, and the visitor can turn the globe at any time.

import { BufferAttribute, DynamicDrawUsage, Vector3, type LineSegments, type Points, type ShaderMaterial } from 'three';
import type { CommonData } from '../data/common';
import { raySphere } from '../globe/coords';
import { dotGeometry, dots, NEVER, type ThickPath } from '../globe/layers';
import { apart, between, WHOLE, type Look } from '../globe/look';
import { SatelliteField } from '../globe/satellite-field';
import { Stage } from '../globe/stage';
import { ACCENT, SHAPE_CODE, THEME, type DotShape } from '../theme';
import { alongTime } from './along';

/** Most laser links any layout draws (the layout "six" has 22,446). */
const LINK_CAPACITY = 2 * 24_000;
const MARK_CAPACITY = 1200;
/** Seconds after which the camera is about there: it covers 63% of the way in this time. */
const GLIDE_S = 0.3;
/** A press that never moves further than this from where it began, and this quick, is a click, not a turn. */
const CLICK_PX = 6;
const CLICK_MS = 700;

export interface Stroke {
  color: string;
  width: number;
  /** A dash pattern in CSS pixels; a path keeps it while its `key` stays the same. */
  dash?: readonly number[];
}

/** How one satellite looks when it is not one of the many. */
export interface SatelliteLook {
  color: string;
  size: number;
  shape?: DotShape;
}

/** A piece of a path that takes `ms` to travel. */
export interface TimedPath {
  points: readonly number[];
  ms: number;
}

export interface Pen {
  /** A line through points (x y z each); the part behind the Earth shows faintly. `key` names
   * the path: its dashes are laid again when the key changes. */
  line(key: string, points: readonly number[], stroke: Stroke): void;
  /** Separate pieces: x y z of one end, then the other, for each. */
  pieces(points: readonly number[], stroke: Stroke): void;
  mark(at: readonly number[], shape: DotShape, color: string, size: number): void;
  /** A name beside a point, `below` or above it. */
  label(at: readonly number[], text: string, below?: boolean): void;
  /** White dots travelling along the pieces, evenly spaced in time: slower where the piece is. */
  messages(pieces: readonly TimedPath[]): void;
}

export class Scene {
  readonly element: HTMLElement;
  readonly field: SatelliteField;
  private readonly stage: Stage;
  private readonly names: HTMLElement;
  private readonly satDots: Points;
  private readonly satMaterial: ShaderMaterial;
  private readonly linkLines: LineSegments;
  private readonly news: Float32Array;
  private readonly lines: { solid: ThickPath; faint: ThickPath; key: string }[] = [];
  private readonly marks: { points: Points; position: BufferAttribute; color: BufferAttribute; size: BufferAttribute; shape: BufferAttribute };
  private readonly labels: { element: HTMLElement; at: Vector3; below: boolean; text: string; width: number }[] = [];
  private used = { lines: 0, marks: 0, labels: 0 };
  private look: Look | null = null;
  private aim: Look | null = null;
  private phase = 0;
  readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(host: HTMLElement, data: CommonData) {
    this.element = document.createElement('div');
    this.element.className = 'globe-box';
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'A globe with satellites and the path of a message');
    this.names = document.createElement('div');
    this.names.className = 'globe-names';
    this.names.setAttribute('aria-hidden', 'true');
    host.append(this.element);
    this.stage = new Stage(this.element, true);
    this.element.append(this.names);

    const { controls } = this.stage.globe;
    // The wheel and a vertical swipe scroll the page: there is something under the globe.
    controls.enableZoom = false;
    controls.minDistance = 0.2;
    this.element.style.touchAction = 'pan-y';
    controls.addEventListener('start', () => (this.aim = null));

    this.field = new SatelliteField(data, new Uint32Array(0), LINK_CAPACITY);
    this.news = new Float32Array(this.field.count).fill(NEVER);
    this.satMaterial = this.stage.dotMaterial({ markColor: '#ffffff', markGrow: 1.5, downColor: '#ffffff' });
    this.satDots = this.field.points(new Float32Array(this.field.count * 3), new Float32Array(this.field.count), this.satMaterial, this.news);
    this.linkLines = this.field.segments(THEME.links, 0.12);
    this.linkLines.visible = false;
    this.stage.add(this.linkLines, this.satDots);
    this.satellites();

    const dynamic = (n: number): BufferAttribute => {
      const a = new BufferAttribute(new Float32Array(MARK_CAPACITY * n), n);
      a.setUsage(DynamicDrawUsage);
      return a;
    };
    const [position, color, size, shape] = [dynamic(3), dynamic(3), dynamic(1), dynamic(1)] as const;
    const geometry = dotGeometry(position, color.array as Float32Array, size.array as Float32Array, undefined, undefined, shape.array as Float32Array);
    for (const [name, a] of [['aColor', color], ['aSize', size], ['aShape', shape]] as const) geometry.setAttribute(name, a);
    const points = dots(geometry, this.stage.dotMaterial());
    points.renderOrder = 4;
    this.stage.add(points);
    this.marks = { points, position, color, size, shape };
  }

  /** Every satellite's look: the muted grey dot, or what `style` gives for it. */
  satellites(style: (sat: number) => SatelliteLook | null = () => null): void {
    const { geometry } = this.satDots;
    const [color, size, shape] = ['aColor', 'aSize', 'aShape'].map((n) => geometry.getAttribute(n) as BufferAttribute) as [BufferAttribute, BufferAttribute, BufferAttribute];
    const plain: SatelliteLook = { color: '#a8a8a8', size: 2.6 };
    for (let i = 0; i < this.field.count; i++) {
      const s = style(i) ?? plain;
      color.set(rgb(s.color), 3 * i);
      size.array[i] = s.size;
      shape.array[i] = SHAPE_CODE[s.shape ?? 'disc'];
    }
    for (const a of [color, size, shape]) a.needsUpdate = true;
    this.stage.invalidate();
  }

  /** Satellites that turn white at a time (the clock's seconds): news as it spreads. */
  spread(times: readonly (number | null)[] | null): void {
    for (let i = 0; i < this.news.length; i++) this.news[i] = times?.[i] ?? NEVER;
    (this.satDots.geometry.getAttribute('aMark') as BufferAttribute).needsUpdate = true;
    this.stage.invalidate();
  }

  /** Draw these laser links faintly (satellite index pairs); null draws none. */
  links(pairs: Uint32Array | null, opacity = 0.12): void {
    this.linkLines.visible = pairs !== null;
    if (pairs !== null) this.field.setLinks(pairs);
    (this.linkLines.material as { opacity: number }).opacity = opacity;
    this.stage.invalidate();
  }

  /** Turn to `look`; at once the first time, and when the visitor's device asks for less motion. */
  turnTo(look: Look): void {
    this.element.dataset.look = 'moving';
    if (this.look === null || this.still) this.stand(look);
    else {
      this.look = this.standing();
      this.aim = look;
    }
  }

  /** Pass real time: the camera glides, and with `playing` the messages move on. */
  tick(real_s: number, playing: boolean): void {
    if (playing && !this.still) this.phase = (this.phase + real_s * 0.8) % 1000;
    if (this.aim === null || this.look === null) {
      this.element.dataset.look = 'still';
      return;
    }
    const next = between(this.look, this.aim, 1 - Math.exp(-real_s / GLIDE_S));
    this.stand(apart(next, this.aim) < 1e-3 ? this.aim : next, this.aim);
  }

  /** Move the satellites to window time `t_s` and paint; false while their positions load. */
  draw(t_s: number, clock_s: number, paint: (pen: Pen) => void): boolean {
    if (!this.field.update(t_s)) return false;
    (this.satMaterial.uniforms.uTime as { value: number }).value = clock_s;
    this.used = { lines: 0, marks: 0, labels: 0 };
    paint(this.pen);
    for (const l of this.lines.slice(this.used.lines)) {
      l.solid.set([]);
      l.faint.set([]);
      l.key = '';
    }
    for (const l of this.labels.slice(this.used.labels)) l.element.hidden = true;
    for (const a of [this.marks.position, this.marks.color, this.marks.size, this.marks.shape]) a.needsUpdate = true;
    this.marks.points.geometry.setDrawRange(0, this.used.marks);
    this.stage.invalidate();
    return true;
  }

  /** Draw if anything changed; called every frame. */
  render(): void {
    this.stage.render();
    this.placeNames();
  }

  /** Something of the page's own changed the picture (a window that was hidden, a new font). */
  invalidate(): void {
    this.stage.invalidate();
  }

  /** Calls `onPick` with the place on the Earth under a click or tap. */
  onPick(onPick: (at: { lat_deg: number; lon_deg: number; x: number; y: number }) => void): () => void {
    let down: { x: number; y: number; at: number } | null = null;
    const strayed = (e: PointerEvent, d: { x: number; y: number }): boolean => Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX;
    const press = (e: PointerEvent): void => {
      down = e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
    };
    // Out and back is a turn too, so the whole way counts, not only its two ends.
    const move = (e: PointerEvent): void => {
      if (down !== null && e.isPrimary && strayed(e, down)) down = null;
    };
    const release = (e: PointerEvent): void => {
      const d = down;
      down = null;
      if (d === null || strayed(e, d) || performance.now() - d.at > CLICK_MS) return;
      const at = this.stage.pick(e.clientX, e.clientY);
      if (at !== null) onPick({ ...at, x: e.clientX, y: e.clientY });
    };
    this.element.addEventListener('pointerdown', press);
    this.element.addEventListener('pointermove', move);
    this.element.addEventListener('pointerup', release);
    return () => {
      this.element.removeEventListener('pointerdown', press);
      this.element.removeEventListener('pointermove', move);
      this.element.removeEventListener('pointerup', release);
    };
  }

  dispose(): void {
    this.stage.dispose();
    this.element.remove();
  }

  private readonly pen: Pen = {
    line: (key, points, stroke) => {
      const l = this.lineAt(this.used.lines++);
      l.solid.set(points);
      l.faint.set(points);
      this.style(l, stroke);
      if (l.key !== key && stroke.dash !== undefined && points.length > 3) {
        l.solid.layDashes();
        l.faint.layDashes();
      }
      l.key = key;
    },
    pieces: (points, stroke) => {
      const l = this.lineAt(this.used.lines++);
      l.solid.setPieces(points);
      l.faint.setPieces(points);
      this.style(l, stroke);
      l.key = '';
    },
    mark: (at, shape, color, size) => {
      const n = this.used.marks;
      if (n >= MARK_CAPACITY) return;
      this.used.marks++;
      this.marks.position.set(at, 3 * n);
      this.marks.color.set(rgb(color), 3 * n);
      this.marks.size.array[n] = size;
      this.marks.shape.array[n] = SHAPE_CODE[shape];
    },
    label: (at, text, below = false) => {
      const l = this.labelAt(this.used.labels++);
      l.at.set(at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
      l.below = below;
      if (l.text !== text) {
        l.text = text;
        l.element.textContent = text;
        l.element.hidden = false;
        l.width = l.element.offsetWidth;
      }
    },
    messages: (pieces) => {
      if (this.still) return;
      for (const p of alongTime(pieces, this.phase)) this.pen.mark(p, 'disc', '#ffffff', 5);
    },
  };

  private style(l: { solid: ThickPath; faint: ThickPath }, stroke: Stroke): void {
    for (const path of [l.solid, l.faint]) {
      path.setStyle({ color: stroke.color, dash: stroke.dash ?? [] });
      path.material.linewidth = stroke.width;
    }
    this.stage.invalidate();
  }

  private lineAt(i: number): { solid: ThickPath; faint: ThickPath; key: string } {
    let l = this.lines[i];
    if (l === undefined) {
      // The faint one ignores the Earth in front of it: a path keeps its other half.
      const faint = this.stage.path(ACCENT, 1, 0.22);
      faint.material.depthTest = false;
      faint.object.renderOrder = 1;
      const solid = this.stage.path(ACCENT, 1);
      solid.material.depthWrite = false;
      solid.object.renderOrder = 3;
      l = { solid, faint, key: '' };
      this.lines.push(l);
    }
    return l;
  }

  private labelAt(i: number): { element: HTMLElement; at: Vector3; below: boolean; text: string; width: number } {
    let l = this.labels[i];
    if (l === undefined) {
      const element = document.createElement('span');
      this.names.append(element);
      l = { element, at: new Vector3(), below: false, text: '', width: 0 };
      this.labels.push(l);
    }
    return l;
  }

  /** Put every name beside its point as the camera sees it now; none for a point behind the Earth. */
  private placeNames(): void {
    const { camera } = this.stage.globe;
    const [w, h] = [this.element.clientWidth, this.element.clientHeight];
    for (const l of this.labels.slice(0, this.used.labels)) {
      const way = l.at.clone().sub(camera.position);
      const hit = raySphere(camera.position.toArray(), way.toArray(), 0.999);
      const hidden = hit !== null && Math.hypot(hit[0] - camera.position.x, hit[1] - camera.position.y, hit[2] - camera.position.z) < way.length();
      const p = l.at.clone().project(camera);
      const out = Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
      if (l.element.hidden !== (hidden || out)) l.element.hidden = hidden || out;
      if (hidden || out) continue;
      const x = Math.max(l.width / 2 + 4, Math.min(w - l.width / 2 - 4, ((p.x + 1) / 2) * w));
      const y = ((1 - p.y) / 2) * h;
      const place = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, ${l.below ? '10px' : 'calc(-100% - 8px)'})`;
      if (l.element.style.transform !== place) l.element.style.transform = place;
    }
  }

  private standing(): Look {
    const { camera, controls } = this.stage.globe;
    return { target: controls.target.toArray(), camera: camera.position.toArray(), up: camera.up.toArray() };
  }

  private stand(look: Look, towards = look): void {
    this.look = look;
    if (towards === look) this.aim = null;
    this.stage.globe.stand(look.target, look.camera, look.up);
    // Closer than the whole globe, the picture is a round window on it.
    this.element.classList.toggle('window', Math.hypot(...towards.target) > 0 || Math.hypot(...towards.camera) < WHOLE - 0.1);
  }
}

const RGB = new Map<string, number[]>();

/** A colour as the dots' material takes it (linear, as three.js works). */
function rgb(hex: string): number[] {
  let c = RGB.get(hex);
  if (c === undefined) {
    const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    c = [1, 3, 5].map((k) => linear(parseInt(hex.slice(k, k + 2), 16) / 255));
    RGB.set(hex, c);
  }
  return c;
}
