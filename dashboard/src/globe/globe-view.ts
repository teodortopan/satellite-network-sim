// One WebGL renderer and one camera drawing one or more views of the globe. Each view is a
// page element; its scene is drawn into the part of the shared canvas under that element
// (viewport and scissor), so three side-by-side lanes cost one WebGL context, one upload of
// the shared satellite positions per frame, and one set of controls that turns them together.
//
// render() is called every frame but draws only when the picture would change: the camera
// moved, a view moved or changed size on the page, or whoever changed a scene said so with
// invalidate(). A paused globe that nobody touches costs nothing.

import { PerspectiveCamera, Vector3, WebGLRenderer, type Scene } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface View {
  element: HTMLElement;
  scene: Scene;
  /** Called before the view is drawn with its size in device pixels. */
  beforeRender?: (widthPx: number, heightPx: number, pixelRatio: number) => void;
}

/** The camera distance (Earth radii from the centre) at which dots have their nominal size. */
const NOMINAL_DISTANCE = 3;

export class GlobeView {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(32, 1, 0.01, 100);
  readonly controls: OrbitControls;
  private readonly views: View[] = [];
  private readonly resize: ResizeObserver;
  private dirty = true;
  /** Where every view was when last drawn. */
  private drawnLayout = '';
  private draws = 0;

  constructor(
    readonly host: HTMLElement,
    background: string,
  ) {
    const canvas = document.createElement('canvas');
    canvas.className = 'globe-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.prepend(canvas);
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(background, 1);
    this.renderer.setScissorTest(true);
    this.controls = new OrbitControls(this.camera, host);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 9;
    this.controls.addEventListener('change', this.invalidate);
    canvas.addEventListener('webglcontextrestored', this.invalidate);
    // Setting the size empties the canvas.
    const fit = (): void => {
      this.renderer.setSize(host.clientWidth, host.clientHeight, false);
      this.invalidate();
    };
    this.resize = new ResizeObserver(fit);
    this.resize.observe(host);
    fit();
  }

  /** Something in a view's scene changed: draw at the next render(). */
  readonly invalidate = (): void => {
    this.dirty = true;
  };

  setViews(views: readonly View[]): void {
    this.views.splice(0, this.views.length, ...views);
    this.invalidate();
  }

  /** Look at the globe from above `direction` (scene coordinates), `distance` radii out. */
  lookFrom(direction: readonly number[], distance: number): void {
    const d = new Vector3(direction[0], direction[1], direction[2]).normalize();
    this.camera.position.copy(d.multiplyScalar(distance));
    this.camera.lookAt(0, 0, 0);
    this.controls.update();
    this.invalidate();
  }

  /** Stand at `camera` and turn to `target` (scene coordinates), with `up` pointing up in the
   * picture; dragging then turns around the target. */
  stand(target: readonly number[], camera: readonly number[], up: readonly number[]): void {
    this.camera.up.set(up[0] ?? 0, up[1] ?? 1, up[2] ?? 0);
    this.controls.target.set(target[0] ?? 0, target[1] ?? 0, target[2] ?? 0);
    this.camera.position.set(camera[0] ?? 0, camera[1] ?? 0, camera[2] ?? 0);
    this.controls.update();
    this.invalidate();
  }

  /** How much bigger dots are drawn than at the nominal distance (they grow as one zooms in). */
  get zoom(): number {
    return Math.sqrt(NOMINAL_DISTANCE / this.camera.position.length());
  }

  /** Draw the views if anything changed since the last time (called every frame). */
  render(): void {
    // Moves the camera on while a turn dies out, and says so with a change event.
    this.controls.update();
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    const rects = this.views.map((v) => v.element.getBoundingClientRect());
    const onScreen = rects.map((r) => r.width >= 1 && r.height >= 1 && r.bottom >= 0 && r.top <= window.innerHeight);
    const layout = rects.map((r, i) => (onScreen[i] === true ? `${r.left - canvasRect.left} ${canvasRect.bottom - r.bottom} ${r.width} ${r.height}` : 'off')).join();
    if (!this.dirty && layout === this.drawnLayout) return;
    this.dirty = false;
    this.drawnLayout = layout;
    // For the browser test: how many times the globe was drawn.
    this.renderer.domElement.dataset.draws = String(++this.draws);
    const ratio = this.renderer.getPixelRatio();
    this.renderer.setScissor(0, 0, canvasRect.width, canvasRect.height);
    this.renderer.clear();
    for (const [i, view] of this.views.entries()) {
      const r = rects[i];
      if (r === undefined || onScreen[i] !== true) continue;
      const left = r.left - canvasRect.left;
      const bottom = canvasRect.bottom - r.bottom;
      this.renderer.setViewport(left, bottom, r.width, r.height);
      this.renderer.setScissor(left, bottom, r.width, r.height);
      this.camera.aspect = r.width / r.height;
      this.camera.updateProjectionMatrix();
      view.beforeRender?.(r.width * ratio, r.height * ratio, ratio);
      this.renderer.render(view.scene, this.camera);
    }
  }

  dispose(): void {
    this.resize.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
