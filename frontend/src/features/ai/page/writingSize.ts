/** Measures how large somebody writes. Pure. */
import type { StrokeElement } from '@/features/canvas';

/** Dots and dashes are lower than this many widths of the pen. */
const MIN_LETTER = 3;
/** Taller than this many typical letters is an integral sign or a part of a drawing. */
const MAX_LETTER = 2;
/** Nearly the tallest letters: capitals, digits and the brackets around them. */
const TALL_QUANTILE = 0.85;
/** As high as those, or a little lower. An "a" is not. */
const SHARE_OF_TALL = 0.72;
/** Brackets are taller than capitals, and some formulas have many of them. */
const CAPITAL_QUANTILE = 0.4;
/** A minus is this many times wider than high, and clearly lower than letters. A whole word is not. */
const DASH = { width: 3, shareOfTall: 0.4 };

/** The heights of the strokes that can be letters, in ascending order, without the width of the pen. */
export function letterHeights(strokes: readonly StrokeElement[]): number[] {
  return strokes
    .filter(({ height, size }) => height > size * MIN_LETTER)
    .map(({ height, size }) => height - size)
    .toSorted((a, b) => a - b);
}

/** The height of a capital letter, or null when there are no letters. */
export function capitalHeight(strokes: readonly StrokeElement[]): number | null {
  const heights = letterHeights(withoutDashes(strokes));
  const typical = median(heights);
  if (typical === undefined) return null;
  const letters = heights.filter((height) => height <= typical * MAX_LETTER);
  const tall = letters[Math.floor(letters.length * TALL_QUANTILE)] ?? typical;
  const capitals = letters.filter((height) => height >= tall * SHARE_OF_TALL);
  return capitals[Math.floor(capitals.length * CAPITAL_QUANTILE)] ?? typical;
}

/** In large writing with a fine pen, the lines of "=" are high enough to pass for letters. */
function withoutDashes(strokes: readonly StrokeElement[]): StrokeElement[] {
  const heights = letterHeights(strokes);
  const tall = heights[Math.floor(heights.length * TALL_QUANTILE)] ?? 0;
  return strokes.filter(({ width, height, size }) => {
    const isFlat = width - size > DASH.width * (height - size);
    return !(isFlat && height - size < DASH.shareOfTall * tall);
  });
}

/** Of values in ascending order. */
export function median(sorted: readonly number[]): number | undefined {
  return sorted[Math.floor(sorted.length / 2)];
}
