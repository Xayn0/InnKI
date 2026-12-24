/** Finds the lines of handwriting, for what has to add to them or must not cut through them. Pure. */
import { rectCenter, rectUnion } from '../model/geometry';
import type { Rect, StrokeElement } from '../model/types';
import { groupIntoRows } from './clusterStrokes';
import { capitalHeight } from './writingSize';

export interface WritingLine {
  bounds: Rect;
  strokes: StrokeElement[];
}

/**
 * Lines from top to bottom. Exponents, or letters that are a little too high or low, come out as rows
 * of their own. No two lines are closer to each other than the height of a capital, so such a row
 * belongs to the one before.
 */
export function writingLines(strokes: readonly StrokeElement[]): WritingLine[] {
  const letter = capitalHeight(strokes) ?? 0;
  const lines: WritingLine[] = [];
  for (const row of groupIntoRows(strokes, (stroke) => stroke)) {
    const bounds = rectUnion(row);
    if (!bounds) continue;
    const before = lines.at(-1);
    if (before && rectCenter(bounds).y - rectCenter(before.bounds).y < letter) {
      before.bounds = rectUnion([before.bounds, bounds]) ?? before.bounds;
      before.strokes.push(...row);
    } else {
      lines.push({ bounds, strokes: row });
    }
  }
  return lines;
}
