/**
 * Moves the camera of one canvas view: directly while the user drags or pinches, and smoothly
 * for zoom buttons, "reveal" and the glide after a flick. Any direct input stops an animation, so
 * the canvas can always be caught mid-flight.
 */
import {
  clampZoom,
  fitRect,
  panCamera,
  revealCamera,
  screenToWorld,
  zoomCameraAt,
} from '../model/camera';
import { returnCamera } from '../model/homeCamera';
import { rectUnion } from '../model/geometry';
import { sceneElements } from '../model/elements';
import type { Camera, Point, Rect, SceneData, Size } from '../model/types';
import type { ViewStore } from '../state/viewStore';
import type { GestureMove } from './input/TouchGesture';

const MOVE_MS = 260;
/** Time constant of the glide after a flick; similar to native scrolling on tablets. */
const GLIDE_DECAY_MS = 325;
/** Slower than this (pixels per millisecond) is a deliberate stop, not a flick. */
const MIN_GLIDE_SPEED = 0.15;
const ZOOM_STEP = 1.25;

export class CameraController {
  private readonly view: ViewStore;
  private frame = 0;

  constructor(view: ViewStore) {
    this.view = view;
  }

  panBy(delta: Point): void {
    this.stop();
    this.set(panCamera(this.camera, delta));
  }

  zoomBy(factor: number, at: Point): void {
    this.stop();
    this.set(zoomCameraAt(this.camera, at, this.camera.zoom * factor));
  }

  /** Follows a finger gesture: pan, plus zoom about the point between the fingers. */
  pinch({ pan, center, scale }: GestureMove): void {
    this.stop();
    const panned = panCamera(this.camera, pan);
    this.set(zoomCameraAt(panned, center, panned.zoom * scale));
  }

  zoomIn(): void {
    this.zoomTo(this.camera.zoom * ZOOM_STEP);
  }

  zoomOut(): void {
    this.zoomTo(this.camera.zoom / ZOOM_STEP);
  }

  /** Zooms about the middle of the screen. */
  zoomTo(zoom: number): void {
    this.moveTo(zoomCameraAt(this.camera, this.screenCenter(), clampZoom(zoom)));
  }

  fitContent(scene: SceneData): void {
    const bounds = rectUnion(sceneElements(scene));
    if (bounds) this.moveTo(fitRect(bounds, this.viewport));
  }

  /** Goes back to the content from somewhere on empty paper. */
  returnTo(scene: SceneData): void {
    this.moveTo(returnCamera(this.camera, scene, this.viewport));
  }

  /** Brings a world rect into view with the smallest possible change. */
  reveal(rect: Rect): void {
    this.moveTo(revealCamera(this.camera, rect, this.viewport));
  }

  /** Lets the canvas coast to a halt after a flick. `velocity` is in screen pixels per ms. */
  glide(velocity: Point): void {
    if (Math.hypot(velocity.x, velocity.y) < MIN_GLIDE_SPEED || prefersReducedMotion()) return;
    const start = this.camera;
    this.animate((elapsed) => {
      const decay = Math.exp(-elapsed / GLIDE_DECAY_MS);
      const travelled = GLIDE_DECAY_MS * (1 - decay);
      this.set(panCamera(start, { x: velocity.x * travelled, y: velocity.y * travelled }));
      return decay > 0.01;
    });
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
  }

  private moveTo(target: Camera): void {
    this.stop();
    const start = this.camera;
    if (target === start) return;
    if (prefersReducedMotion()) {
      this.set(target);
      return;
    }
    const center = this.screenCenter();
    const from = screenToWorld(start, center);
    const to = screenToWorld(target, center);
    this.animate((elapsed) => {
      const t = Math.min(1, elapsed / MOVE_MS);
      if (t === 1) {
        this.set(target);
        return false;
      }
      const eased = 1 - (1 - t) ** 3;
      // Interpolating the zoom geometrically makes it look like a constant speed.
      const zoom = start.zoom * (target.zoom / start.zoom) ** eased;
      this.set({
        x: from.x + (to.x - from.x) * eased - center.x / zoom,
        y: from.y + (to.y - from.y) * eased - center.y / zoom,
        zoom,
      });
      return true;
    });
  }

  /** Calls `step` with the elapsed time on every frame until it returns false. */
  private animate(step: (elapsed: number) => boolean): void {
    this.stop();
    const startedAt = performance.now();
    const tick = (now: number) => {
      if (step(Math.max(0, now - startedAt))) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private get camera(): Camera {
    return this.view.getState().camera;
  }

  private get viewport(): Size {
    return this.view.getState().viewport;
  }

  private screenCenter(): Point {
    return { x: this.viewport.width / 2, y: this.viewport.height / 2 };
  }

  private set(camera: Camera): void {
    this.view.setState({ camera });
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
