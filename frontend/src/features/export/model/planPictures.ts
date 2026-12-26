import {
  capitalHeight,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { paginate } from './paginate';
import { contentBounds } from './pageLayout';

export const MAX_PIXELS = 16_000_000;
export const MAX_SIDE = 8192;

const GOOD_CAPITAL = 40;
const MIN_CAPITAL = 16;

const USUAL_SCALE = 2;

const MIN_TYPED_SCALE = 1.5;
const EDGE = 20;

export interface PicturePlan {
  area: Rect;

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
