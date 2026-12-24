/**
 * How large the picture of a draft or a selection is: large enough to read every letter, and within
 * what browsers can draw. Safari allows less than others. A draft that does not fit is split between
 * its lines into several pictures. Pure.
 */
import {
  capitalHeight,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { paginate } from './paginate';
import { contentBounds } from './pageLayout';

/** Safari on iPhones and iPads draws no canvas with more pixels than 4096 by 4096. */
export const MAX_PIXELS = 16_000_000;
export const MAX_SIDE = 8192;

/** Heights of a capital letter in pixels: what is aimed for, and what is still read with ease. */
const GOOD_CAPITAL = 40;
const MIN_CAPITAL = 16;
/** Without handwriting: twice the size on screen, as sharp as a screen with fine pixels. */
const USUAL_SCALE = 2;
/** Typed text is this small at least, however large the handwriting beside it is. */
const MIN_TYPED_SCALE = 1.5;
const EDGE = 20;

export interface PicturePlan {
  /** The part of the world that the picture shows. */
  area: Rect;
  /** Pixels per world unit. */
  scale: number;
  ids: ElementId[];
}

export function planPictures(
  elements: readonly CanvasElement[],
  { split = true }: { split?: boolean } = {},
): PicturePlan[] {
  const content = contentBounds(elements);
  if (!content) return [];
  const area = grow(content);
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const capital = capitalHeight(strokes);
  const hasTyped = elements.some(({ type }) => type === 'text' || type === 'block');
  const wanted = Math.max(
    capital ? GOOD_CAPITAL / capital : USUAL_SCALE,
    hasTyped ? MIN_TYPED_SCALE : 0,
  );
  const readable = capital ? MIN_CAPITAL / capital : 1;
  const whole = Math.min(wanted, scaleWithinLimits(area));
  if (!split || whole >= readable) {
    return [{ area, scale: whole, ids: elements.map(({ id }) => id) }];
  }

  const scale = Math.min(wanted, MAX_SIDE / area.width);
  const partHeight = Math.min(MAX_SIDE, MAX_PIXELS / (area.width * scale)) / scale;
  return paginate(elements, partHeight - 2 * EDGE).map((page) => {
    const part = grow({ x: content.x, y: page.top, width: content.width, height: page.height });
    return { area: part, scale: Math.min(scale, scaleWithinLimits(part)), ids: page.ids };
  });
}

function scaleWithinLimits({ width, height }: Rect): number {
  return Math.min(MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
}

function grow({ x, y, width, height }: Rect): Rect {
  return { x: x - EDGE, y: y - EDGE, width: width + 2 * EDGE, height: height + 2 * EDGE };
}
