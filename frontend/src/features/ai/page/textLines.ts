/** How the lines of a block of writing are arranged, so that more of them can be added to it. Pure. */
import {
  groupIntoRows,
  rectBottom,
  rectCenter,
  rectUnion,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { capitalHeight, median } from './writingSize';

export interface TextLines {
  /** Where most of the lines start. Some are indented, and the first one can be a title. */
  leftEdge: number;
  /** From the middle of one line to the middle of the next. Null for a single line. */
  distance: number | null;
  /** The blank space between two lines. Null for a single line. */
  gap: number | null;
}

/** Null when nothing is written. */
export function readLines(strokes: readonly StrokeElement[]): TextLines | null {
  const lines = linesOf(strokes);
  const starts = lines.map(({ x }) => x).toSorted((a, b) => a - b);
  const leftEdge = starts[Math.floor(starts.length / 4)];
  if (leftEdge === undefined) return null;
  const between = (measure: (upper: Rect, lower: Rect) => number) => {
    const values = lines.slice(1).map((line, index) => measure(lines[index] ?? line, line));
    return median(values.toSorted((a, b) => a - b)) ?? null;
  };
  return {
    leftEdge,
    distance: between((upper, lower) => rectCenter(lower).y - rectCenter(upper).y),
    gap: between((upper, lower) => Math.max(0, lower.y - rectBottom(upper))),
  };
}

/**
 * Exponents, or letters that are a little too high or low, come out as rows of their own. No two lines
 * are closer to each other than the height of a capital, so such a row belongs to the one before.
 */
function linesOf(strokes: readonly StrokeElement[]): Rect[] {
  const letter = capitalHeight(strokes) ?? 0;
  const lines: Rect[] = [];
  for (const row of groupIntoRows(strokes, (stroke) => stroke)) {
    const bounds = rectUnion(row);
    if (!bounds) continue;
    const before = lines.at(-1);
    if (before && rectCenter(bounds).y - rectCenter(before).y < letter) {
      lines[lines.length - 1] = rectUnion([before, bounds]) ?? before;
    } else {
      lines.push(bounds);
    }
  }
  return lines;
}
