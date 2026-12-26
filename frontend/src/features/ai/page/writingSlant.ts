import { distance, type Point, type StrokeElement } from '@/features/canvas';

const STEP = 0.2;

const STEEP = 1.5;

export function letterSlant(
  strokes: readonly StrokeElement[],
  letterHeight: number,
): number | null {
  let lean = 0;
  let height = 0;
  for (const { points } of strokes) {
    let from: Point | null = null;
    for (let index = 0; index + 2 < points.length; index += 3) {
      const to = { x: points[index]!, y: points[index + 1]! };
      if (from && distance(from, to) < STEP * letterHeight) continue;
      if (from && Math.abs(to.y - from.y) > STEEP * Math.abs(to.x - from.x)) {
        lean += (from.x - to.x) * Math.sign(to.y - from.y);
        height += Math.abs(to.y - from.y);
      }
      from = to;
    }
  }
  return height > 0 ? lean / height : null;
}
