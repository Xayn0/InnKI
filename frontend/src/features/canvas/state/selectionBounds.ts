import { worldRectToScreen } from '../model/camera';
import { pickElements } from '../model/elements';
import {
  distance,
  inflateRect,
  rectBottom,
  rectContainsPoint,
  rectRight,
  rectUnion,
  translateRect,
} from '../model/geometry';
import { scaledRect, type ResizeCorner } from '../model/scale';
import type { Point, Rect } from '../model/types';
import type { SceneStore } from './sceneStore';
import type { ViewStore } from './viewStore';

const SELECTION_PADDING_PX = 10;

export function selectionScreenRect(store: SceneStore, view: ViewStore): Rect | null {
  const { scene, selection } = store.getState();
  const { camera, interaction } = view.getState();
  const bounds = rectUnion(pickElements(scene, selection));
  if (!bounds) return null;
  const shown =
    interaction.kind === 'moving'
      ? translateRect(bounds, interaction.offset)
      : interaction.kind === 'resizing'
        ? scaledRect(interaction.origin, interaction.anchor, interaction.scale)
        : bounds;
  return inflateRect(worldRectToScreen(camera, shown), SELECTION_PADDING_PX);
}

export function resizeCornerPositions(rect: Rect): Record<ResizeCorner, Point> {
  return {
    nw: { x: rect.x, y: rect.y },
    ne: { x: rectRight(rect), y: rect.y },
    sw: { x: rect.x, y: rectBottom(rect) },
    se: { x: rectRight(rect), y: rectBottom(rect) },
  };
}

export function resizeHandleAt(
  screenPoint: Point,
  rect: Rect,
  hitRadius: number,
): ResizeCorner | null {
  const effectiveRadius = rectContainsPoint(rect, screenPoint)
    ? Math.min(hitRadius, Math.min(rect.width, rect.height) * 0.25)
    : hitRadius;
  const corners = resizeCornerPositions(rect);
  let best: ResizeCorner | null = null;
  let bestDistance = effectiveRadius;
  for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
    const dist = distance(screenPoint, corners[corner]);
    if (dist <= bestDistance) {
      bestDistance = dist;
      best = corner;
    }
  }
  return best;
}

export function resizeCornerCursor(corner: ResizeCorner): 'nwse-resize' | 'nesw-resize' {
  return corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize';
}
