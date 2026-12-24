/**
 * Finds out how the user writes around a place, so that what the AI adds there looks like a part of the
 * same page: the size of the letters, and for handwriting also the color, the thickness of the line and
 * the slant. Pure.
 */
import {
  inkWidth,
  pressureFor,
  rectContainsRect,
  rectDistance,
  sceneElements,
  type CanvasElement,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { HandwritingStyle } from '@/features/handwriting';
import { clamp } from '@/shared/lib/clamp';
import { capitalHeight, median } from '../page/writingSize';
import { letterSlant } from '../page/writingSlant';

/** This many of the nearest strokes are about two lines, which are enough to measure letters. */
const ENOUGH_STROKES = 40;
const MAX_STROKES = 300;
/** Fewer strokes than this are often a drawing, and nobody wants letters as large as that. */
const FEW_STROKES = 5;
/**
 * The height of the capitals that typed content and marks of the usual size (a scale of 1) go with. On
 * an empty page, capitals are this many pixels high on the screen.
 */
export const USUAL_LETTER = 22;
/** Typed text has this size next to such capitals. */
const USUAL_FONT_SIZE = 20;
const SMALLEST_SCALE = 0.1;
/** A pen that is too thin for large letters makes them hard to read. Relative to their height. */
const THINNEST = 0.08;
/** Letters that lean more are hard to read. */
const SLANTS = { min: -0.08, max: 0.28 };

/** The height of capitals where nobody has written by hand: what goes with the nearest typed content. */
export function usualLetterHeight(place: Rect, scene: SceneData, zoom: number): number {
  const typed = sceneElements(scene)
    .flatMap((element) => {
      const scale = typedScale(element);
      return scale === null ? [] : [{ scale, distance: rectDistance(element, place) }];
    })
    .toSorted((a, b) => a.distance - b.distance);
  return USUAL_LETTER * (typed[0]?.scale ?? 1 / zoom);
}

function typedScale(element: CanvasElement): number | null {
  switch (element.type) {
    case 'block':
      return element.scale ?? 1;
    case 'text':
      return element.fontSize / USUAL_FONT_SIZE;
    case 'pdf-page':
      return 1;
    default:
      return null;
  }
}

/** How large typed content and marks have to be next to such capitals. */
export function scaleFor(letterHeight: number): number {
  return Math.max(SMALLEST_SCALE, Math.round((letterHeight / USUAL_LETTER) * 100) / 100);
}

/** `usual` is for pages without handwriting. */
export function letterHeightNear(
  place: Rect,
  written: readonly StrokeElement[],
  usual: number,
): number {
  const strokes = strokesNear(place, written);
  const measured = letterHeight(strokes) ?? usual;
  return strokes.length < FEW_STROKES ? Math.min(measured, usual) : measured;
}

type Hand = Omit<HandwritingStyle, 'letterHeight' | 'lineDistance'>;

/**
 * Writes lines and letters like those of the user. What counts is how thick the lines are on the paper:
 * with the same pen, some people press hard and others hardly touch the paper. `pen` is what the user
 * has picked in the toolbar, for pages without handwriting.
 */
export function handNear(
  place: Rect,
  written: readonly StrokeElement[],
  pen: Pick<Hand, 'color' | 'size'>,
  letterHeight: number,
): Hand {
  const strokes = strokesNear(place, written);
  const color = mostCommon(strokes.map((stroke) => stroke.color));
  const size = mostCommon(strokes.map((stroke) => stroke.size));
  if (color === undefined || size === undefined) {
    return { color: pen.color, size: Math.max(pen.size, THINNEST * letterHeight) };
  }
  const widths = strokes
    .filter((stroke) => stroke.size === size)
    .slice(0, ENOUGH_STROKES)
    .map(inkWidth)
    .toSorted((a, b) => a - b);
  const slant = strokes.length < FEW_STROKES ? null : letterSlant(strokes, letterHeight);
  return {
    color,
    size,
    pressure: pressureFor(median(widths) ?? size, size),
    slant: slant === null ? undefined : clamp(slant, SLANTS.min, SLANTS.max),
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
