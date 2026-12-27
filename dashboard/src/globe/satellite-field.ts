// Every satellite's position at the clock's time, in scene coordinates, shared by all the views
// of a story; and the index lists that leave out satellites (and their links) with no position.

import { BufferAttribute, Color, type LineSegments, type Points, type ShaderMaterial } from 'three';
import type { CommonData } from '../data/common';
import { shellColor } from '../theme';
import { ecefArrayToScene } from './coords';
import { positionsAt, samplePair } from './interpolation';
import { dotGeometry, dots, linkSegments, sharedPositions } from './layers';

export class SatelliteField {
  readonly count: number;
  readonly position: BufferAttribute;
  /** The drawable satellites, as an index list for a points object. */
  readonly pointIndex: BufferAttribute;
  /** The planned links whose two satellites are drawable, as an index list for segments. */
  readonly linkIndex: BufferAttribute;
  /** RGB per satellite: its shell's muted grey. */
  readonly shellColors: Float32Array;
  /** How many entries of pointIndex and linkIndex are in use (for draw ranges). */
  pointCount = 0;
  linkIndexCount = 0;
  private readonly ecef: Float32Array;
  private readonly drawable: Uint8Array;
  private readonly lastDrawable: Uint8Array;
  private lastSample = -1;

  constructor(
    private readonly data: CommonData,
    private linkPairs: Uint32Array,
    linkCapacity = linkPairs.length,
  ) {
    this.count = data.satellites.norad.length;
    this.position = sharedPositions(this.count);
    this.pointIndex = new BufferAttribute(new Uint32Array(this.count), 1);
    this.linkIndex = new BufferAttribute(new Uint32Array(Math.max(linkCapacity, linkPairs.length)), 1);
    this.ecef = new Float32Array(this.count * 3);
    this.drawable = new Uint8Array(this.count);
    this.lastDrawable = new Uint8Array(this.count).fill(2);
    this.shellColors = new Float32Array(this.count * 3);
    const color = new Color();
    data.satellites.shell.forEach((shell, i) => {
      color.set(shellColor(shell));
      this.shellColors.set([color.r, color.g, color.b], 3 * i);
    });
  }

  /** Move every satellite to window time `t_s`; false, moving nothing, while the positions
   * at that time are not in memory (the clock's gate asks for them). */
  update(t_s: number): boolean {
    const chunk = this.data.positions.at(t_s);
    if (chunk === null) return false;
    const { sample_step_s } = this.data.source.manifest.settings;
    const t = t_s - chunk.first_sample * sample_step_s;
    positionsAt(chunk.data, this.count, chunk.samples, sample_step_s, t, this.ecef, this.drawable);
    ecefArrayToScene(this.ecef, this.position.array as Float32Array, this.count);
    this.position.needsUpdate = true;
    const s0 = chunk.first_sample + samplePair(t, sample_step_s, chunk.samples).s0;
    if (s0 !== this.lastSample) {
      this.lastSample = s0;
      this.updateIndices();
    }
    return true;
  }

  isDrawable(sat: number): boolean {
    return this.drawable[sat] === 1;
  }

  /** The links drawn from now on (satellite index pairs, at most the capacity given). */
  setLinks(pairs: Uint32Array): void {
    if (pairs.length > this.linkIndex.count) throw new RangeError('more links than the field was made for');
    this.linkPairs = pairs;
    this.updateLinks();
  }

  /** The satellites as one dots object with these colours, sizes and shapes, drawn when drawable. */
  points(
    colors: Float32Array,
    sizes: Float32Array,
    material: ShaderMaterial,
    mark?: Float32Array,
    down?: Float32Array,
    shapes?: Float32Array,
  ): Points {
    const geometry = dotGeometry(this.position, colors, sizes, mark, down, shapes);
    geometry.setIndex(this.pointIndex);
    const object = dots(geometry, material);
    object.onBeforeRender = () => geometry.setDrawRange(0, this.pointCount);
    return object;
  }

  /** The links of setLinks (or the constructor) whose two ends are drawable, as segments. */
  segments(color: string, opacity: number): LineSegments {
    const lines = linkSegments(this.position, this.linkIndex, color, opacity);
    lines.onBeforeRender = () => lines.geometry.setDrawRange(0, this.linkIndexCount);
    return lines;
  }

  private updateIndices(): void {
    if (this.drawable.every((d, i) => d === this.lastDrawable[i])) return;
    this.lastDrawable.set(this.drawable);
    const points = this.pointIndex.array as Uint32Array;
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.drawable[i] === 1) points[n++] = i;
    this.pointIndex.needsUpdate = true;
    this.pointCount = n;
    this.updateLinks();
  }

  private updateLinks(): void {
    const links = this.linkIndex.array as Uint32Array;
    let m = 0;
    for (let k = 0; k < this.linkPairs.length; k += 2) {
      const a = this.linkPairs[k] as number;
      const b = this.linkPairs[k + 1] as number;
      if (this.drawable[a] === 1 && this.drawable[b] === 1) {
        links[m++] = a;
        links[m++] = b;
      }
    }
    this.linkIndex.needsUpdate = true;
    this.linkIndexCount = m;
  }
}
