/**
 * Finds out how the user writes around a place, so that what the AI writes there by hand looks like a
 * part of the same page: the color, the pen and the size of the letters. Pure.
 */
import { rectContainsRect, rectDistance, type Rect, type StrokeElement } from '@/features/canvas';
import type { HandwritingStyle } from '@/features/handwriting';
import { capitalHeight } from '../page/writingSize';

/** This many of the nearest strokes are about two lines, which are enough to measure letters. */
const ENOUGH_STROKES = 40;
const MAX_STROKES = 300;
/** Fewer strokes than this are often a drawing, and nobody wants letters as large as that. */
const FEW_STROKES = 5;
/** Without letters to go by, a capital is this high on the screen, in pixels. */
const USUAL_LETTER_PX = 22;

export function usualLetterHeight(zoom: number): number {
  return USUAL_LETTER_PX / zoom;
}

/** `usual` is for pages without handwriting. */
export function handwritingNear(
  place: Rect,
  written: readonly StrokeElement[],
  usual: HandwritingStyle,
): HandwritingStyle {
  const strokes = strokesNear(place, written);
  const measured = letterHeight(strokes) ?? usual.letterHeight;
  const isUncertain = strokes.length < FEW_STROKES;
  return {
    color: mostCommon(strokes.map(({ color }) => color)) ?? usual.color,
    size: mostCommon(strokes.map(({ size }) => size)) ?? usual.size,
    letterHeight: isUncertain ? Math.min(measured, usual.letterHeight) : measured,
  };
}

function strokesNear(place: Rect, written: readonly StrokeElement[]): StrokeElement[] {
  const pen = written.filter(({ tool }) => tool === 'pen');
  // Results next to results would otherwise get smaller and smaller.
  const byUser = pen.filter(({ author }) => author === 'user');
  return (
    (byUser.length > 0 ? byUser : pen)
      // Of a large place, the latest strokes show how the user writes now.
      .toReversed()
      .map((stroke) => ({ stroke, distance: rectDistance(stroke, place) }))
      .toSorted((a, b) => a.distance - b.distance)
      .slice(0, MAX_STROKES)
      .filter(({ distance }, index) => distance === 0 || index < ENOUGH_STROKES)
      .map(({ stroke }) => stroke)
  );
}

/** Null when there are no letters. */
function letterHeight(strokes: readonly StrokeElement[]): number | null {
  // A circle or a box around something, such as the node of a graph, is not a letter.
  const isAround = (stroke: StrokeElement) =>
    strokes.some((other) => other !== stroke && rectContainsRect(stroke, other));
  return capitalHeight(strokes.filter((stroke) => !isAround(stroke)));
}

function mostCommon<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
}
