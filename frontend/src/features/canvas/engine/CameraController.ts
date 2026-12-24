/**
 * Moves the camera of one canvas view: directly while the user drags or pinches, and smoothly
 * for zoom buttons, "reveal" and the glide after a flick. Any direct input stops an animation, so
 * the canvas can always be caught mid-flight. Every movement stops at the limits of the paper.
 */
import { shallow } from 'zustand/shallow';
import { clampZoom, panCamera, revealCamera, zoomCameraAt } from '../model/camera';
import { overviewCamera, returnCamera } from '../model/homeCamera';
import { rectUnion } from '../model/geometry';
import { cornerCamera, keepOnPaper, type Paper } from '../model/paper';
import type { Camera, Point, Rect, Size } from '../model/types';
import { paperOf, type SceneStore } from '../state/sceneStore';
import type { ViewStore } from '../state/viewStore';
import type { GestureMove } from './input/TouchGesture';

const MOVE_MS = 260;
/** Time constant of the glide after a flick; similar to native scrolling on tablets. */
const GLIDE_DECAY_MS = 325;
/** Slower than this (pixels per millisecond) is a deliberate stop, not a flick. */
const MIN_GLIDE_SPEED = 0.15;
const ZOOM_STEP = 1.25;

export class CameraController {
  private readonly store: SceneStore;
  private readonly view: ViewStore;
  private frame = 0;
  /** Where a smooth movement is going. Null when there is none. */
  private goal: Camera | null = null;

  constructor(store: SceneStore, view: ViewStore) {
    this.store = store;
    this.view = view;
  }

  panBy(delta: Point): void {
    this.stop();
    this.follow(panCamera(this.camera, delta));
  }

  zoomBy(factor: number, at: Point): void {
    this.stop();
    this.follow(zoomCameraAt(this.camera, at, this.camera.zoom * factor));
  }

  /** Follows a finger gesture: pan, plus zoom about the point between the fingers. */
  pinch({ pan, center, scale }: GestureMove): void {
    this.stop();
    const panned = panCamera(this.camera, pan);
    this.follow(zoomCameraAt(panned, center, panned.zoom * scale));
  }

  /**
   * The left edge of the canvas has moved on the screen, because a side panel makes or takes room. The
   * content stays where the user sees it. A view at the left edge of the paper glides back to that edge,
   * so that a panel neither leaves an empty strip there nor covers what is next to it.
   */
  followEdge(distance: number): void {
    const { corner } = this.paper;
    const edge = corner ? cornerCamera(corner, this.camera.zoom).x : -Infinity;
    // Another panel may move while the view is still on its way to the edge.
    const wasAtEdge = (this.goal ?? this.camera).x <= edge;
    this.stop();
    const camera = panCamera(this.camera, { x: -distance, y: 0 });
    this.set(camera);
    if (wasAtEdge || camera.x < edge) this.moveTo({ ...camera, x: edge });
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

  fitContent(): void {
    const { scene, paperCorner } = this.store.getState();
    this.moveTo(overviewCamera(scene, this.viewport, paperCorner));
  }

  /** Goes back to the content from somewhere on empty paper. */
  returnToContent(): void {
    const { scene, paperCorner } = this.store.getState();
    this.moveTo(returnCamera(this.camera, scene, this.viewport, paperCorner));
  }

  /** Brings a world rect into view with the smallest possible change. */
  reveal(rect: Rect): void {
    // It counts as content, because a text that has just been started is not in the scene yet.
    const { corner, content } = this.paper;
    const paper = { corner, content: rectUnion(content ? [content, rect] : [rect]) };
    this.moveTo(revealCamera(this.camera, rect, this.viewport), paper);
  }

  /** Lets the canvas coast to a halt after a flick. `velocity` is in screen pixels per ms. */
  glide(velocity: Point): void {
    if (Math.hypot(velocity.x, velocity.y) < MIN_GLIDE_SPEED || prefersReducedMotion()) return;
    const start = this.camera;
    this.animate((elapsed) => {
      const decay = Math.exp(-elapsed / GLIDE_DECAY_MS);
      const travelled = GLIDE_DECAY_MS * (1 - decay);
      this.follow(panCamera(start, { x: velocity.x * travelled, y: velocity.y * travelled }));
      return decay > 0.01;
    });
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.goal = null;
  }

  private moveTo(goal: Camera, paper = this.paper): void {
    this.stop();
    const start = this.camera;
    if (goal === start) return;
    const target = keepOnPaper(goal, paper, this.viewport);
    if (prefersReducedMotion()) {
      this.set(target);
      return;
    }
    this.animate((elapsed) => {
      const t = Math.min(1, elapsed / MOVE_MS);
      if (t === 1) {
        this.set(target);
        this.goal = null;
        return false;
      }
      const eased = 1 - (1 - t) ** 3;
      // Interpolating the zoom geometrically makes it look like a constant speed.
      const zoom = start.zoom * (target.zoom / start.zoom) ** eased;
      // The position follows the size of a screen in the world. What has the same place on the screen
      // before and after, such as the corner of the paper, then keeps it all the time.
      const share =
        target.zoom === start.zoom
          ? eased
          : (1 / zoom - 1 / start.zoom) / (1 / target.zoom - 1 / start.zoom);
      this.set({
        x: start.x + (target.x - start.x) * share,
        y: start.y + (target.y - start.y) * share,
        zoom,
      });
      return true;
    });
    this.goal = target;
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

  /** Goes where the user moves the view to, as far as there is paper. */
  private follow(camera: Camera): void {
    this.set(keepOnPaper(camera, this.paper, this.viewport, this.camera));
  }

  private get paper(): Paper {
    return paperOf(this.store.getState());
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
    // Pushing on at the edge of the paper is no reason to paint again.
    if (shallow(camera, this.camera)) return;
    this.view.setState({ camera });
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
