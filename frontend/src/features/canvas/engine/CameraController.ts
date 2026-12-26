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

const GLIDE_DECAY_MS = 325;

const MIN_GLIDE_SPEED = 0.15;
const ZOOM_STEP = 1.25;

export class CameraController {
  private readonly store: SceneStore;
  private readonly view: ViewStore;
  private frame = 0;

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

  pinch({ pan, center, scale }: GestureMove): void {
    this.stop();
    const panned = panCamera(this.camera, pan);
    this.follow(zoomCameraAt(panned, center, panned.zoom * scale));
  }

  followEdge(distance: number): void {
    const { corner } = this.paper;
    const edge = corner ? cornerCamera(corner, this.camera.zoom).x : -Infinity;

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

  zoomTo(zoom: number): void {
    this.moveTo(zoomCameraAt(this.camera, this.screenCenter(), clampZoom(zoom)));
  }

  fitContent(): void {
    const { scene, paperCorner } = this.store.getState();
    this.moveTo(overviewCamera(scene, this.viewport, paperCorner));
  }

  returnToContent(): void {
    const { scene, paperCorner } = this.store.getState();
    this.moveTo(returnCamera(this.camera, scene, this.viewport, paperCorner));
  }

  reveal(rect: Rect): void {
    const { corner, content } = this.paper;
    const paper = { corner, content: rectUnion(content ? [content, rect] : [rect]) };
    this.moveTo(revealCamera(this.camera, rect, this.viewport), paper);
  }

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

      const zoom = start.zoom * (target.zoom / start.zoom) ** eased;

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

  private animate(step: (elapsed: number) => boolean): void {
    this.stop();
    const startedAt = performance.now();
    const tick = (now: number) => {
      if (step(Math.max(0, now - startedAt))) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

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
    if (shallow(camera, this.camera)) return;
    this.view.setState({ camera });
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
