import { assertNever } from '@/shared/lib/assert';
import { clamp } from '@/shared/lib/clamp';
import { moveElement } from './elements';
import { rectRight, rectBottom } from './geometry';
import type { CanvasElement, Point, Rect } from './types';

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

export const MIN_RESIZE_DIMENSION = 16;
export const MIN_RESIZE_SCALE = 0.2;
export const MAX_RESIZE_SCALE = 5;

const MIN_STROKE_SIZE = 1.2;
const MIN_TEXT_FONT_SIZE = 8;
const MAX_TEXT_FONT_SIZE = 240;
const MIN_BLOCK_SCALE = 0.25;
const MAX_BLOCK_SCALE = 6;
const MIN_ANNOTATION_SCALE = 0.35;
const MAX_ANNOTATION_SCALE = 5;

export function canScaleElement(element: CanvasElement): boolean {
  return element.type !== 'pdf-page' && !element.locked;
}

export function canScaleElements(elements: readonly CanvasElement[]): boolean {
  return elements.length > 0 && elements.every(canScaleElement);
}

export function oppositeCorner(rect: Rect, corner: ResizeCorner): Point {
  switch (corner) {
    case 'nw':
      return { x: rectRight(rect), y: rectBottom(rect) };
    case 'ne':
      return { x: rect.x, y: rectBottom(rect) };
    case 'sw':
      return { x: rectRight(rect), y: rect.y };
    case 'se':
      return { x: rect.x, y: rect.y };
    default:
      return assertNever(corner);
  }
}

export function cornerPoint(rect: Rect, corner: ResizeCorner): Point {
  switch (corner) {
    case 'nw':
      return { x: rect.x, y: rect.y };
    case 'ne':
      return { x: rectRight(rect), y: rect.y };
    case 'sw':
      return { x: rect.x, y: rectBottom(rect) };
    case 'se':
      return { x: rectRight(rect), y: rectBottom(rect) };
    default:
      return assertNever(corner);
  }
}

export function scaledRect(origin: Rect, anchor: Point, scale: number): Rect {
  return {
    x: anchor.x + (origin.x - anchor.x) * scale,
    y: anchor.y + (origin.y - anchor.y) * scale,
    width: origin.width * scale,
    height: origin.height * scale,
  };
}

export function clampScaleToPaper(
  origin: Rect,
  anchor: Point,
  scale: number,
  paperCorner: Point | null,
): number {
  const largestSide = Math.max(1, origin.width, origin.height);
  const minScale = Math.min(1, Math.max(MIN_RESIZE_SCALE, MIN_RESIZE_DIMENSION / largestSide));
  let maxScale = MAX_RESIZE_SCALE;
  if (paperCorner) {
    if (origin.x < anchor.x) {
      maxScale = Math.min(maxScale, (anchor.x - paperCorner.x) / (anchor.x - origin.x));
    }
    if (origin.y < anchor.y) {
      maxScale = Math.min(maxScale, (anchor.y - paperCorner.y) / (anchor.y - origin.y));
    }
  }
  return clamp(scale, minScale, Math.max(minScale, maxScale));
}

export function previewScaleFor(element: CanvasElement, scale: number): number {
  if (element.type === 'text') {
    const fontSize = clamp(
      Math.round(element.fontSize * scale),
      MIN_TEXT_FONT_SIZE,
      MAX_TEXT_FONT_SIZE,
    );
    return fontSize / Math.max(element.fontSize, 1);
  }
  if (element.type === 'block') {
    const prev = element.scale ?? 1;
    return clamp(prev * scale, MIN_BLOCK_SCALE, MAX_BLOCK_SCALE) / Math.max(prev, 1e-6);
  }
  return scale;
}

export function computeCornerScale(
  origin: Rect,
  corner: ResizeCorner,
  pointerWorld: Point,
  paperCorner: Point | null,
): number {
  const anchor = oppositeCorner(origin, corner);
  const start = cornerPoint(origin, corner);
  const startX = start.x - anchor.x;
  const startY = start.y - anchor.y;
  const denom = startX * startX + startY * startY;
  if (denom < 1e-6) return 1;
  const raw = ((pointerWorld.x - anchor.x) * startX + (pointerWorld.y - anchor.y) * startY) / denom;
  return clampScaleToPaper(origin, anchor, raw, paperCorner);
}

export function scaleElement(
  element: CanvasElement,
  origin: Point,
  destination: Point,
  scale: number,
): CanvasElement {
  if (!canScaleElement(element)) return element;
  if (Math.abs(scale - 1) < 1e-4) {
    if (origin.x === destination.x && origin.y === destination.y) return element;
    return moveElement(element, { x: destination.x - origin.x, y: destination.y - origin.y });
  }
  const x = destination.x + (element.x - origin.x) * scale;
  const y = destination.y + (element.y - origin.y) * scale;
  switch (element.type) {
    case 'stroke': {
      const size =
        scale > 1
          ? element.size * Math.pow(scale, 0.55)
          : Math.max(MIN_STROKE_SIZE, element.size * scale);
      return {
        ...element,
        x,
        y,
        width: element.width * scale,
        height: element.height * scale,
        size,
        points: element.points.map((value, index) => (index % 3 === 2 ? value : value * scale)),
      };
    }
    case 'text': {
      const fontSize = clamp(
        Math.round(element.fontSize * scale),
        MIN_TEXT_FONT_SIZE,
        MAX_TEXT_FONT_SIZE,
      );
      const effective = fontSize / Math.max(element.fontSize, 1);
      return {
        ...element,
        x: destination.x + (element.x - origin.x) * effective,
        y: destination.y + (element.y - origin.y) * effective,
        width: Math.max(24, element.width * effective),
        height: Math.max(Math.ceil(fontSize * 1.5), element.height * effective),
        fontSize,
      };
    }
    case 'block': {
      const prevScale = element.scale ?? 1;
      const nextScale = clamp(prevScale * scale, MIN_BLOCK_SCALE, MAX_BLOCK_SCALE);
      const effective = nextScale / Math.max(prevScale, 1e-6);
      return {
        ...element,
        x: destination.x + (element.x - origin.x) * effective,
        y: destination.y + (element.y - origin.y) * effective,
        width: element.width * effective,
        height: element.height * effective,
        scale: nextScale,
      };
    }
    case 'image': {
      const minFactor = Math.min(
        1,
        Math.max(
          MIN_RESIZE_DIMENSION / Math.max(element.width, 1),
          MIN_RESIZE_DIMENSION / Math.max(element.height, 1),
        ),
      );
      const factor = Math.max(scale, minFactor);
      return {
        ...element,
        x,
        y,
        width: element.width * factor,
        height: element.height * factor,
      };
    }
    case 'annotation':
      return {
        ...element,
        x,
        y,
        width: Math.max(12, element.width * scale),
        height: Math.max(12, element.height * scale),
        scale: clamp((element.scale ?? 1) * scale, MIN_ANNOTATION_SCALE, MAX_ANNOTATION_SCALE),
        ...(element.noteOffset
          ? { noteOffset: { x: element.noteOffset.x * scale, y: element.noteOffset.y * scale } }
          : {}),
      };
    case 'pdf-page':
      return element;
    default:
      return assertNever(element);
  }
}

export function scaleElementsAboutAnchor(
  elements: readonly CanvasElement[],
  origin: Rect,
  anchor: Point,
  scale: number,
): CanvasElement[] {
  return elements.map((element) => {
    const effective = previewScaleFor(element, scale);
    const destination: Point = {
      x: anchor.x + (origin.x - anchor.x) * effective,
      y: anchor.y + (origin.y - anchor.y) * effective,
    };
    return scaleElement(element, origin, destination, scale);
  });
}
