import type { Point } from '../model/types';

/**
 * Maps world units to the device pixels of one canvas: `px = (world - origin) * scale`.
 * The screen and the AI snapshot use the same painters with different projections.
 */
export interface Projection {
  originX: number;
  originY: number;
  /** Device pixels per world unit. */
  scale: number;
}

const NO_OFFSET: Point = { x: 0, y: 0 };

/** Makes `context` draw in world units, with (0, 0) at the given world position. */
export function applyProjection(
  context: CanvasRenderingContext2D,
  { originX, originY, scale }: Projection,
  at: Point = NO_OFFSET,
): void {
  context.setTransform(scale, 0, 0, scale, (at.x - originX) * scale, (at.y - originY) * scale);
}
