import { assertNever } from '@/shared/lib/assert';
import { clamp } from '@/shared/lib/clamp';
import {
  inflateRect,
  rectBottom,
  rectCenter,
  rectDistance,
  rectRight,
  rectUnion,
  translateRect,
} from './geometry';
import type { AnnotationElement, Point, Rect, Size } from './types';

const LINE_WIDTH = 2.5;

export const NOTE_FONT_SIZE = 15;
export const NOTE_LINE_HEIGHT = 20;
export const NOTE_MAX_WIDTH = 240;

const NOTE_CHARACTER_WIDTH = NOTE_FONT_SIZE * 0.53;

const LEADER_DISTANCE = 60;

const HIGHLIGHT_OPACITY = 0.22;

export function highlightFill(annotation: AnnotationElement): { box: Rect; opacity: number } {
  const { width, height, color } = annotation;
  const scale = annotation.scale ?? 1;
  return {
    box: { x: -3 * scale, y: -2 * scale, width: width + 6 * scale, height: height + 4 * scale },
    opacity: color.startsWith('ink.highlight') ? 1 : HIGHLIGHT_OPACITY,
  };
}

export function annotationLines(annotation: AnnotationElement): Point[][] {
  const scale = annotation.scale ?? 1;
  return unitLines(inOwnUnits(annotation)).map((line) =>
    line.map(({ x, y }) => ({ x: x * scale, y: y * scale })),
  );
}

export function annotationLineWidth({ scale }: AnnotationElement): number {
  return LINE_WIDTH * Math.sqrt(scale ?? 1);
}

function inOwnUnits(annotation: AnnotationElement): AnnotationElement {
  const { width, height, noteOffset } = annotation;
  const scale = annotation.scale ?? 1;
  return {
    ...annotation,
    width: width / scale,
    height: height / scale,
    noteOffset: noteOffset && { x: noteOffset.x / scale, y: noteOffset.y / scale },
  };
}

function unitLines(annotation: AnnotationElement): Point[][] {
  const { width, height, style } = annotation;
  switch (style) {
    case 'circle':
      return withLeader(annotation, circleAround(width, height));
    case 'underline':
      return withLeader(annotation, underline(width, height));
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

export function markBounds(annotation: AnnotationElement): Rect {
  const drawn = boundsOfPoints(annotationLines(annotation).flat());
  const { x, y, width, height } = annotation;
  const target = { x, y, width, height };
  return (drawn && rectUnion([target, translateRect(drawn, target)])) ?? target;
}

export function noteBounds(annotation: AnnotationElement): Rect | null {
  if (!annotation.note) return null;
  const size = noteSize(annotation.note, annotation.scale ?? 1);
  return translateRect({ ...notePosition(annotation), ...size }, annotation);
}

export function noteSize(note: string, scale = 1): Size {
  const shown = note.replace(/\\[a-z]+/gi, 'x').replace(/[$\\{}^_]/g, '');
  const width = shown.length * NOTE_CHARACTER_WIDTH;

  const lines = width <= NOTE_MAX_WIDTH ? 1 : Math.ceil(width / (NOTE_MAX_WIDTH * 0.85));
  return {
    width: Math.min(width, NOTE_MAX_WIDTH) * scale,
    height: lines * NOTE_LINE_HEIGHT * scale,
  };
}

export function notePosition(annotation: AnnotationElement): Point {
  const scale = annotation.scale ?? 1;
  const { x, y } = unitNotePosition(inOwnUnits(annotation));
  return { x: x * scale, y: y * scale };
}

function unitNotePosition(annotation: AnnotationElement): Point {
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

function arrow(annotation: AnnotationElement): Point[][] {
  const target = { x: 0, y: 0, width: annotation.width, height: annotation.height };
  const [from, tip] = shaft(localNoteBox(annotation), target);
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

function withLeader(annotation: AnnotationElement, mark: Point[]): Point[][] {
  const bounds = boundsOfPoints(mark);
  if (!annotation.note || !bounds) return [mark];
  const note = localNoteBox(annotation);
  return rectDistance(note, bounds) > LEADER_DISTANCE ? [mark, shaft(note, bounds)] : [mark];
}

function shaft(note: Rect, target: Rect): [from: Point, tip: Point] {
  const from = closestPoint(inflateRect(note, 6), rectCenter(target));
  return [from, closestPoint(inflateRect(target, 5), from)];
}

function localNoteBox(annotation: AnnotationElement): Rect {
  return { ...unitNotePosition(annotation), ...noteSize(annotation.note ?? '') };
}

function boundsOfPoints(points: readonly Point[]): Rect | null {
  return rectUnion(points.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));
}

function closestPoint(rect: Rect, point: Point): Point {
  return {
    x: clamp(point.x, rect.x, rectRight(rect)),
    y: clamp(point.y, rect.y, rectBottom(rect)),
  };
}

function markSize(annotation: AnnotationElement): number {
  return clamp(annotation.height * 0.6, 16, 26);
}

function placeBeside(annotation: AnnotationElement, unit: number[]): Point[] {
  const size = markSize(annotation);
  const left = annotation.width + 10;
  const top = (annotation.height - size) / 2;
  const points: Point[] = [];
  for (let i = 0; i + 1 < unit.length; i += 2) {
    points.push({ x: left + unit[i]! * size, y: top + unit[i + 1]! * size });
  }
  return points;
}
