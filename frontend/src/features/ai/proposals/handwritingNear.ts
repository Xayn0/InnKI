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
  capitalHeight,
  median,
} from '@/features/canvas';
import type { HandwritingStyle } from '@/features/handwriting';
import { clamp } from '@/shared/lib/clamp';
import { letterSlant } from '../page/writingSlant';

const ENOUGH_STROKES = 40;
const MAX_STROKES = 300;

const FEW_STROKES = 5;

const MIN_LOCAL_RADIUS = 400;

export const USUAL_LETTER = 22;

const USUAL_FONT_SIZE = 20;
const SMALLEST_SCALE = 0.1;

const THINNEST = 0.08;

const SLANTS = { min: -0.08, max: 0.28 };

export function usualLetterHeight(place: Rect, scene: SceneData, zoom: number): number {
  const typed = sceneElements(scene)
    .flatMap((element) => {
      const scale = typedScale(element);
      return scale === null ? [] : [{ scale, distance: rectDistance(element, place) }];
    })
    .toSorted((a, b) => a.distance - b.distance);
  return USUAL_LETTER * (typed[0]?.scale ?? 1 / Math.min(zoom, 1));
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

export function scaleFor(letterHeight: number): number {
  return Math.max(SMALLEST_SCALE, Math.round((letterHeight / USUAL_LETTER) * 100) / 100);
}

export function letterHeightNear(
  place: Rect,
  written: readonly StrokeElement[],
  usual: number,
): number {
  const strokes = strokesNear(place, written);
  if (strokes.length < FEW_STROKES) return usual;
  const near = letterHeight(strokes);
  const inside = strokesInside(place, written);
  const own = inside.length >= FEW_STROKES ? letterHeight(inside) : null;
  if (own !== null && near !== null) return Math.max(own, near);
  return own ?? near ?? usual;
}

export function surroundingWritingHeight(
  frame: Rect,
  scene: SceneData,
  zoom: number,
): number | null {
  const frameScale = Math.min(frame.width, frame.height) * 0.5;
  const userStrokes = sceneElements(scene).filter(
    (element): element is StrokeElement =>
      element.type === 'stroke' &&
      element.tool === 'pen' &&
      element.author === 'user' &&
      Math.max(element.width, element.height) < frameScale,
  );
  if (userStrokes.length >= FEW_STROKES) {
    const measured = letterHeight(strokesNear(frame, userStrokes));
    if (measured !== null) return measured;
  }
  const hasTyped = sceneElements(scene).some(
    (element) => element.type === 'text' || element.type === 'pdf-page',
  );
  return hasTyped ? usualLetterHeight(frame, scene, zoom) : null;
}

export function readablePenSize(size: number, letterHeight: number): number {
  return Math.max(size, THINNEST * letterHeight);
}

type Hand = Omit<HandwritingStyle, 'letterHeight' | 'lineDistance'>;

export function handNear(
  place: Rect,
  written: readonly StrokeElement[],
  pen: Pick<Hand, 'color' | 'size'>,
  letterHeight: number,
  preferDefaultColor = false,
): Hand {
  const strokes = strokesNear(place, written);
  const hasDefault = strokes.some((stroke) => stroke.color === 'ink.default');
  const strokeColors = strokes.map((stroke) => stroke.color);
  const colorCounts = new Map<string, number>();
  for (const value of strokeColors) colorCounts.set(value, (colorCounts.get(value) ?? 0) + 1);
  const topColor = [...colorCounts].toSorted((a, b) => b[1] - a[1])[0];
  const isMixedWithDefault =
    hasDefault &&
    colorCounts.size >= 2 &&
    topColor !== undefined &&
    topColor[1] / strokeColors.length < 0.75;
  const color =
    (preferDefaultColor && hasDefault) || isMixedWithDefault ? 'ink.default' : topColor?.[0];
  const commonSize = mostCommon(strokes.map((stroke) => stroke.size));
  if (color === undefined || commonSize === undefined) {
    return { color: pen.color, size: readablePenSize(pen.size, letterHeight) };
  }
  const widths = strokes
    .filter((stroke) => stroke.size === commonSize)
    .slice(0, ENOUGH_STROKES)
    .map(inkWidth)
    .toSorted((a, b) => a - b);
  const isDrawingOnly = strokes.length < FEW_STROKES;
  const size = isDrawingOnly ? readablePenSize(commonSize, letterHeight) : commonSize;
  const slant = isDrawingOnly ? null : letterSlant(strokes, letterHeight);
  return {
    color,
    size,
    pressure: pressureFor(median(widths) ?? commonSize, commonSize),
    slant: slant === null ? undefined : clamp(slant, SLANTS.min, SLANTS.max),
  };
}

export function writingStrokesOf(
  elements: readonly CanvasElement[],
  fallback: readonly StrokeElement[],
): StrokeElement[] {
  const userPen = elements.filter(
    (element): element is StrokeElement =>
      element.type === 'stroke' && element.tool === 'pen' && element.author === 'user',
  );
  if (userPen.length >= FEW_STROKES && letterHeight(userPen) !== null) return userPen;
  return [...fallback];
}

function strokesInside(place: Rect, written: readonly StrokeElement[]): StrokeElement[] {
  const pen = written.filter(({ tool }) => tool === 'pen');
  const inside = pen.toReversed().filter((stroke) => rectDistance(stroke, place) === 0);
  const byUser = inside.filter(({ author }) => author === 'user');
  return (byUser.length >= FEW_STROKES ? byUser : inside).slice(0, MAX_STROKES);
}

function strokesNear(place: Rect, written: readonly StrokeElement[]): StrokeElement[] {
  const pen = written.filter(({ tool }) => tool === 'pen');
  const localRadius = Math.max(place.width, place.height, MIN_LOCAL_RADIUS);
  const measured = pen
    .toReversed()
    .map((stroke) => ({ stroke, distance: rectDistance(stroke, place) }));
  const localUser = measured.filter(
    ({ stroke, distance }) => stroke.author === 'user' && distance <= localRadius,
  );
  const localAny = measured.filter(({ distance }) => distance <= localRadius);
  const byUser = measured.filter(({ stroke }) => stroke.author === 'user');
  const pool =
    localUser.length >= FEW_STROKES
      ? byUser
      : localAny.length >= FEW_STROKES
        ? localAny
        : localAny.length > 0
          ? measured
          : byUser.length > 0
            ? byUser
            : measured;
  return pool
    .toSorted((a, b) => a.distance - b.distance)
    .slice(0, MAX_STROKES)
    .filter(({ distance }, index) => distance === 0 || index < ENOUGH_STROKES)
    .map(({ stroke }) => stroke);
}

function letterHeight(strokes: readonly StrokeElement[]): number | null {
  const isAround = (stroke: StrokeElement) =>
    strokes.some((other) => other !== stroke && rectContainsRect(stroke, other));
  return capitalHeight(strokes.filter((stroke) => !isAround(stroke)));
}

function mostCommon<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
}
