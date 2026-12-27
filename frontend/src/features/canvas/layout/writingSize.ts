import type { StrokeElement } from '../model/types';

const MIN_LETTER = 3;

const MAX_LETTER = 2;

const TALL_QUANTILE = 0.85;

const SHARE_OF_TALL = 0.72;

const CAPITAL_QUANTILE = 0.4;

const DASH = { width: 2.2, shareOfTall: 0.4 };

export function letterHeights(strokes: readonly StrokeElement[]): number[] {
  return strokes
    .filter(({ height, size }) => height > size * MIN_LETTER)
    .map(({ height, size }) => height - size)
    .toSorted((a, b) => a - b);
}

export function capitalHeight(strokes: readonly StrokeElement[]): number | null {
  const heights = letterHeights(withoutDashes(strokes));
  const typical = median(heights);
  if (typical === undefined) return null;
  const letters = heights.filter((height) => height <= typical * MAX_LETTER);
  const tall = letters[Math.floor(letters.length * TALL_QUANTILE)] ?? typical;
  const capitals = letters.filter((height) => height >= tall * SHARE_OF_TALL);
  return capitals[Math.floor(capitals.length * CAPITAL_QUANTILE)] ?? typical;
}

function withoutDashes(strokes: readonly StrokeElement[]): StrokeElement[] {
  const heights = letterHeights(strokes);
  const tall = heights[Math.floor(heights.length * TALL_QUANTILE)] ?? 0;
  return strokes.filter(({ width, height, size }) => {
    const isFlat = width - size > DASH.width * (height - size);
    return !(isFlat && height - size < DASH.shareOfTall * tall);
  });
}

export function median(sorted: readonly number[]): number | undefined {
  return sorted[Math.floor(sorted.length / 2)];
}
