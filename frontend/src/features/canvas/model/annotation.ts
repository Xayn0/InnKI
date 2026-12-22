/**
 * Geometry of AI annotations (circle, underline, arrow, check, cross, highlight).
 *
 * Marks are plain polylines so the painter and the eraser agree on where a mark actually is.
 * All coordinates are relative to the annotation's (x, y).
 */
import { assertNever } from '@/shared/lib/assert';
import { rectCenter } from './geometry';
import type { AnnotationElement, Point, Rect } from './types';

/** Line width of annotation marks in world units. */
export const ANNOTATION_LINE_WIDTH = 2.5;

export const NOTE_FONT_SIZE = 15;
export const NOTE_LINE_HEIGHT = 20;
export const NOTE_MAX_WIDTH = 240;

/** The lines that make up an annotation's mark. A highlight is a filled box and has none. */
export function annotationLines(annotation: AnnotationElement): Point[][] {
  const { width, height, style } = annotation;
  switch (style) {
    case 'circle':
      return [circleAround(width, height)];
    case 'underline':
      return [underline(width, height)];
    case 'arrow':
      return arrow(annotation);
    case 'check':
      return [placeBeside(annotation, [0, 0.55, 0.35, 0.95, 1, 0.05])];
    case 'cross':
      return [
        placeBeside(annotation, [0.05, 0.05, 0.95, 0.95]),
        placeBeside(annotation, [0.95, 0.05, 0.05, 0.95]),
      ];
    case 'highlight':
      return [];
    default:
      return assertNever(style);
  }
}

/** Where the note's text goes: the given offset, or a readable spot beside the target. */
export function notePosition(annotation: AnnotationElement): Point {
  if (annotation.noteOffset) return annotation.noteOffset;
  switch (annotation.style) {
    case 'arrow':
      return { x: annotation.width + 56, y: -36 };
    case 'check':
    case 'cross':
      return { x: annotation.width + markSize(annotation) + 18, y: 0 };
    case 'circle':
    case 'underline':
    case 'highlight':
      return { x: annotation.width + 24, y: 0 };
    default:
      return assertNever(annotation.style);
  }
}

/** Slightly tilted ellipse that overshoots its start, like a circle drawn by hand. */
function circleAround(width: number, height: number): Point[] {
  const radiusX = width / 2 + 10 + width * 0.06;
  const radiusY = height / 2 + 9 + height * 0.12;
  const steps = 64;
  const start = -0.7 * Math.PI;
  const sweep = 2.12 * Math.PI;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const angle = start + sweep * t;
    const spread = 1 + 0.05 * t;
    return {
      x: width / 2 + Math.cos(angle) * radiusX * spread,
      y: height / 2 + Math.sin(angle) * radiusY * spread + Math.cos(angle) * height * 0.03,
    };
  });
}

function underline(width: number, height: number): Point[] {
  const y = height + 5;
  return [
    { x: -2, y },
    { x: width * 0.5, y: y + 1.5 },
    { x: width + 2, y: y - 0.5 },
  ];
}

/** A shaft from the note to the nearest edge of the target, plus the two sides of its head. */
function arrow(annotation: AnnotationElement): Point[][] {
  const target = { x: 0, y: 0, width: annotation.width, height: annotation.height };
  const from = closestPoint(estimateNoteBox(annotation), rectCenter(target), 6);
  const tip = closestPoint(target, from, 5);
  const angle = Math.atan2(from.y - tip.y, from.x - tip.x);
  const side = (turn: number): Point => ({
    x: tip.x + Math.cos(angle + turn) * 11,
    y: tip.y + Math.sin(angle + turn) * 11,
  });
  return [
    [from, tip],
    [side(0.45), tip, side(-0.45)],
  ];
}

/** Rough extent of the note; its exact size is only known once the text is rendered. */
function estimateNoteBox(annotation: AnnotationElement): Rect {
  const textWidth = (annotation.note?.length ?? 0) * NOTE_FONT_SIZE * 0.5;
  return {
    ...notePosition(annotation),
    width: Math.min(textWidth, NOTE_MAX_WIDTH),
    height: Math.max(1, Math.ceil(textWidth / NOTE_MAX_WIDTH)) * NOTE_LINE_HEIGHT,
  };
}

/** The point of `rect`, grown by `gap`, that is closest to `point`. */
function closestPoint(rect: Rect, point: Point, gap: number): Point {
  return {
    x: Math.min(rect.x + rect.width + gap, Math.max(rect.x - gap, point.x)),
    y: Math.min(rect.y + rect.height + gap, Math.max(rect.y - gap, point.y)),
  };
}

function markSize(annotation: AnnotationElement): number {
  return Math.min(26, Math.max(16, annotation.height * 0.6));
}

/** Scales a unit-square polyline [x, y, ...] and puts it to the right of the target. */
function placeBeside(annotation: AnnotationElement, unit: number[]): Point[] {
  const size = markSize(annotation);
  const left = annotation.width + 10;
  const top = (annotation.height - size) / 2;
  const points: Point[] = [];
  for (let i = 0; i + 1 < unit.length; i += 2) {
    // In range by the loop condition.
    points.push({ x: left + unit[i]! * size, y: top + unit[i + 1]! * size });
  }
  return points;
}
