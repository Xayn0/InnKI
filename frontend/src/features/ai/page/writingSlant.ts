/** Measures how much somebody's letters lean. Pure. */
import { distance, type Point, type StrokeElement } from '@/features/canvas';

/** The path of the pen is looked at in steps of this length, in heights of a capital letter. */
const STEP = 0.2;
/** Only steps that are at least this steep are parts of upright lines. */
const STEEP = 1.5;

/** How far upright lines lean to the right for each unit of height, or null when there are none. */
export function letterSlant(
  strokes: readonly StrokeElement[],
  letterHeight: number,
): number | null {
  let lean = 0;
  let height = 0;
  for (const { points } of strokes) {
    let from: Point | null = null;
    for (let index = 0; index + 2 < points.length; index += 3) {
      // In range by the loop condition.
      const to = { x: points[index]!, y: points[index + 1]! };
      if (from && distance(from, to) < STEP * letterHeight) continue;
      if (from && Math.abs(to.y - from.y) > STEEP * Math.abs(to.x - from.x)) {
        // y points down: whoever leans to the right moves to the left on the way down.
        lean += (from.x - to.x) * Math.sign(to.y - from.y);
        height += Math.abs(to.y - from.y);
      }
      from = to;
    }
  }
  return height > 0 ? lean / height : null;
}
