import { rectCenter, rectUnion } from '../model/geometry';
import type { Rect, StrokeElement } from '../model/types';
import { groupIntoRows } from './clusterStrokes';
import { capitalHeight } from './writingSize';

export interface WritingLine {
  bounds: Rect;
  strokes: StrokeElement[];
}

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
