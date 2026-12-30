import type { Point } from '../model/types';

export interface Projection {
  originX: number;
  originY: number;

  scale: number;
}

const NO_OFFSET: Point = { x: 0, y: 0 };

export function applyProjection(
  context: CanvasRenderingContext2D,
  { originX, originY, scale }: Projection,
  at: Point = NO_OFFSET,
  itemScale = 1,
): void {
  const combined = scale * itemScale;
  context.setTransform(
    combined,
    0,
    0,
    combined,
    (at.x - originX) * scale,
    (at.y - originY) * scale,
  );
}
