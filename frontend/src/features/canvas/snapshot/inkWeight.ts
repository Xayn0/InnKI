import type { Size, StrokeElement } from '../model/types';

const MIN_LINE_PX = 3;

const MAX_SHARE_OF_LETTER = 0.09;

const MIN_DOT_PX = 5;

const TYPICAL_WIDTH = 0.8;

export function extraInkPx(stroke: Size & Pick<StrokeElement, 'size'>, scale: number): number {
  const width = stroke.size * TYPICAL_WIDTH * scale;
  const extent = Math.max(stroke.width, stroke.height);
  const isDot = extent < stroke.size * 2.5;
  const target = isDot ? MIN_DOT_PX : Math.min(MIN_LINE_PX, extent * scale * MAX_SHARE_OF_LETTER);
  return Math.max(0, target - width);
}
