import { clamp } from '@/shared/lib/clamp';
import { noteBounds } from './annotation';
import { FRAME_INSETS } from './camera';
import { sceneElements } from './elements';
import { rectBottom, rectRight, rectUnion } from './geometry';
import type { Camera, CanvasElement, Point, Rect, SceneData, Size } from './types';

const MARGIN = 32;

export const EDGE_PX: Point = { x: 24, y: FRAME_INSETS.top };

const KEPT_PX: Point = { x: 48, y: FRAME_INSETS.top + 48 };

export interface Paper {
  corner: Point | null;

  content: Rect | null;
}

export function findPaperCorner(scene: SceneData): Point | null {
  if (sceneElements(scene).some(({ type }) => type === 'pdf-page')) return null;
  const { x, y } = sceneBounds(scene) ?? { x: 0, y: 0 };
  return { x: x < 0 ? x - MARGIN : 0, y: y < 0 ? y - MARGIN : 0 };
}

export function contentBounds(elements: readonly CanvasElement[]): Rect | null {
  return rectUnion(
    elements.flatMap((element) => {
      const note = element.type === 'annotation' ? noteBounds(element) : null;
      return note ? [element, note] : [element];
    }),
  );
}

const boundsByScene = new WeakMap<SceneData, Rect | null>();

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

export function moveOntoPaper({ x, y }: Point, corner: Point | null): Point {
  return corner ? { x: Math.max(x, corner.x), y: Math.max(y, corner.y) } : { x, y };
}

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

export function clipToPaper(area: Rect, corner: Point | null): Rect {
  const { x, y } = moveOntoPaper(area, corner);
  return {
    x,
    y,
    width: Math.max(0, rectRight(area) - x),
    height: Math.max(0, rectBottom(area) - y),
  };
}

export function cornerCamera(corner: Point, zoom = 1): Camera {
  return { x: corner.x - EDGE_PX.x / zoom, y: corner.y - EDGE_PX.y / zoom, zoom };
}

export function keepOnPaper(
  camera: Camera,
  { corner, content }: Paper,
  viewport: Size,
  from?: Camera,
): Camera {
  if (!corner) return camera;
  const { zoom } = camera;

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
