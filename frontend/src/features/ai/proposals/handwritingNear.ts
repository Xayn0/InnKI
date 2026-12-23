/**
 * Finds out how the user writes around a place, so that what the AI writes there by hand looks like a
 * part of the same page: the color, the pen and the size of the letters. Pure.
 */
import {
  rectContainsRect,
  rectDistance,
  rectsIntersect,
  sceneElements,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { HandwritingStyle } from '@/features/handwriting';
import { clamp } from '@/shared/lib/clamp';

/** This many strokes at the place itself say enough. Otherwise the nearest others count as well. */
const ENOUGH_STROKES = 8;
const MAX_STROKES = 80;
/** Dots and dashes are lower than this many widths of the pen. */
const MIN_LETTER = 3;
/** Taller than this many typical letters is a bracket, an integral sign or a part of a drawing. */
const MAX_LETTER = 2;
/** Most letters are low, such as an "a". About one in four is as high as a capital. */
const CAPITAL_QUANTILE = 0.75;
const LETTER_HEIGHTS = { min: 8, max: 90 };

/** `fallback` is for pages without handwriting. */
export function handwritingNear(
  place: Rect,
  scene: SceneData,
  fallback: HandwritingStyle,
): HandwritingStyle {
  const strokes = strokesNear(place, scene);
  if (strokes.length === 0) return fallback;
  return {
    color: mostCommon(strokes.map(({ color }) => color)) ?? fallback.color,
    size: mostCommon(strokes.map(({ size }) => size)) ?? fallback.size,
    letterHeight: letterHeight(strokes) ?? fallback.letterHeight,
  };
}

function strokesNear(place: Rect, scene: SceneData): StrokeElement[] {
  const pen = sceneElements(scene).filter(
    (element): element is StrokeElement => element.type === 'stroke' && element.tool === 'pen',
  );
  // Results next to results would otherwise get smaller and smaller.
  const byUser = pen.filter(({ author }) => author === 'user');
  const strokes = byUser.length > 0 ? byUser : pen;
  const there = strokes.filter((stroke) => rectsIntersect(stroke, place));
  if (there.length >= ENOUGH_STROKES) return there.slice(0, MAX_STROKES);
  return strokes
    .toSorted((a, b) => rectDistance(a, place) - rectDistance(b, place))
    .slice(0, MAX_STROKES);
}

/** The height of a capital letter, or null when there are no letters. */
function letterHeight(strokes: readonly StrokeElement[]): number | null {
  const heights = strokes
    .filter((stroke) => stroke.height > stroke.size * MIN_LETTER)
    // A circle or a box around something, such as the node of a graph, is not a letter.
    .filter(
      (stroke) => !strokes.some((other) => other !== stroke && rectContainsRect(stroke, other)),
    )
    .map(({ height }) => height)
    .toSorted((a, b) => a - b);
  const typical = quantile(heights, 0.5);
  if (typical === undefined) return null;
  const letters = heights.filter((height) => height <= typical * MAX_LETTER);
  const capital = quantile(letters, CAPITAL_QUANTILE) ?? typical;
  return clamp(capital, LETTER_HEIGHTS.min, LETTER_HEIGHTS.max);
}

function quantile(sorted: readonly number[], share: number): number | undefined {
  return sorted[Math.floor(sorted.length * share)];
}

function mostCommon<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
}
