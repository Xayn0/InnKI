/**
 * The paper of a draft. It has a fixed corner at the top left, beyond which there is nothing, and no
 * end to the right and downwards, where it grows with its content. A PDF has pages instead of paper:
 * its corner is null, and nothing here limits it.
 */
import { clamp } from '@/shared/lib/clamp';
import { noteBounds } from './annotation';
import { FRAME_INSETS } from './camera';
import { sceneElements } from './elements';
import { rectBottom, rectRight, rectUnion } from './geometry';
import type { Camera, CanvasElement, Point, Rect, SceneData, Size } from './types';

/** Paper left free around content that lies to the left of (0, 0) or above it. */
const MARGIN = 32;

/**
 * How far the view goes beyond the corner, in screen pixels at every zoom. It makes the edges visible
 * and brings the first line out from under the toolbar.
 */
export const EDGE_PX: Point = { x: 24, y: FRAME_INSETS.top };

/** The last bit of the content stays in view, clear of the toolbar, so that nobody gets lost. */
const KEPT_PX: Point = { x: 48, y: FRAME_INSETS.top + 48 };

/** What limits a view. */
export interface Paper {
  corner: Point | null;
  /** Bounds of everything on the paper. Null while it is empty. */
  content: Rect | null;
}

/**
 * The corner of a document that is being opened: (0, 0), unless it was written with version 1.0, whose
 * canvas had no edges. Such content stays where it is, and the paper begins a little before it.
 */
export function findPaperCorner(scene: SceneData): Point | null {
  if (sceneElements(scene).some(({ type }) => type === 'pdf-page')) return null;
  const { x, y } = sceneBounds(scene) ?? { x: 0, y: 0 };
  return { x: x < 0 ? x - MARGIN : 0, y: y < 0 ? y - MARGIN : 0 };
}

/** The outline of an AI mark does not count: like ink, it may end at the edge of the paper. */
export function contentBounds(elements: readonly CanvasElement[]): Rect | null {
  return rectUnion(
    elements.flatMap((element) => {
      const note = element.type === 'annotation' ? noteBounds(element) : null;
      return note ? [element, note] : [element];
    }),
  );
}

const boundsByScene = new WeakMap<SceneData, Rect | null>();

/** Asked for on every step of a pan, so the answer is kept for as long as the scene is. */
export function sceneBounds(scene: SceneData): Rect | null {
  let bounds = boundsByScene.get(scene);
  if (bounds === undefined) {
    bounds = contentBounds(sceneElements(scene));
    boundsByScene.set(scene, bounds);
  }
  return bounds;
}

export function isOnPaper({ x, y }: Point, corner: Point | null): boolean {
  return !corner || (x >= corner.x && y >= corner.y);
}

/** The closest place for something with this top left corner that is on the paper. */
export function moveOntoPaper({ x, y }: Point, corner: Point | null): Point {
  return corner ? { x: Math.max(x, corner.x), y: Math.max(y, corner.y) } : { x, y };
}

/** Shortens a move of elements so that all of them stop when the first one reaches the edge. */
export function stopAtEdge(
  elements: readonly CanvasElement[],
  offset: Point,
  corner: Point | null,
): Point {
  const bounds = contentBounds(elements);
  if (!bounds || !corner) return offset;
  return {
    x: Math.max(offset.x, corner.x - bounds.x),
    y: Math.max(offset.y, corner.y - bounds.y),
  };
}

/** The part of an area that is on the paper. */
export function clipToPaper(area: Rect, corner: Point | null): Rect {
  const { x, y } = moveOntoPaper(area, corner);
  return {
    x,
    y,
    width: Math.max(0, rectRight(area) - x),
    height: Math.max(0, rectBottom(area) - y),
  };
}

/** The view at the beginning of the paper. */
export function cornerCamera(corner: Point, zoom = 1): Camera {
  return { x: corner.x - EDGE_PX.x / zoom, y: corner.y - EDGE_PX.y / zoom, zoom };
}

/**
 * Keeps a view within the paper: not beyond its corner, and not farther than one screen of free paper
 * after the content. An empty draft is a single screen.
 *
 * `from` is the view that the user is moving. What it shows may stay in view even if it is out of
 * bounds, for example after an undo, so that the canvas never jumps under the fingers.
 */
export function keepOnPaper(
  camera: Camera,
  { corner, content }: Paper,
  viewport: Size,
  from?: Camera,
): Camera {
  if (!corner) return camera;
  const { zoom } = camera;
  // Zoomed in, a screen is still as much paper as at 100%.
  const freeZoom = Math.min(zoom, 1);

  const limit = (axis: 'x' | 'y', length: number, contentEnd: number): number => {
    let first = corner[axis] - EDGE_PX[axis] / zoom;
    let end = Math.max(first, contentEnd - KEPT_PX[axis] / zoom) + length / freeZoom;
    if (from) {
      first = Math.min(first, corner[axis] - ((corner[axis] - from[axis]) * from.zoom) / zoom);
      end = Math.max(end, from[axis] + length / from.zoom);
    }
    return clamp(camera[axis], first, end - length / zoom);
  };

  return {
    x: limit('x', viewport.width, content ? rectRight(content) : -Infinity),
    y: limit('y', viewport.height, content ? rectBottom(content) : -Infinity),
    zoom,
  };
}
