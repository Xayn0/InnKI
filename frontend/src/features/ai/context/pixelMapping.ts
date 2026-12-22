/**
 * Converts between the snapshot's pixels, the only coordinates the server knows, and world
 * coordinates. The world rect stays in the browser.
 */
import { intersection, type Rect } from '@/features/canvas';
import type { PixelRect } from '../protocol';

export interface PixelMapping {
  /** The part of the canvas that the snapshot shows. */
  worldRect: Rect;
  widthPx: number;
  heightPx: number;
}

export function toPixelRect(mapping: PixelMapping, rect: Rect): PixelRect {
  const { worldRect, scaleX, scaleY } = scales(mapping);
  return {
    x: (rect.x - worldRect.x) * scaleX,
    y: (rect.y - worldRect.y) * scaleY,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  };
}

export function toWorldRect(mapping: PixelMapping, rect: PixelRect): Rect {
  const { worldRect, scaleX, scaleY } = scales(mapping);
  return {
    x: worldRect.x + rect.x / scaleX,
    y: worldRect.y + rect.y / scaleY,
    width: rect.width / scaleX,
    height: rect.height / scaleY,
  };
}

/** The visible part of a world rect in whole pixels, or null when the image does not show it. */
export function toVisiblePixels(mapping: PixelMapping, rect: Rect): PixelRect | null {
  const image = { x: 0, y: 0, width: mapping.widthPx, height: mapping.heightPx };
  const visible = intersection(toPixelRect(mapping, rect), image);
  if (!visible) return null;
  return {
    x: Math.round(visible.x),
    y: Math.round(visible.y),
    width: Math.round(visible.width),
    height: Math.round(visible.height),
  };
}

function scales({ worldRect, widthPx, heightPx }: PixelMapping) {
  // Rounding to whole pixels can make the two scales differ slightly.
  return { worldRect, scaleX: widthPx / worldRect.width, scaleY: heightPx / worldRect.height };
}
