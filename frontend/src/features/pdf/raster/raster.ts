/** A rendered bitmap of a PDF page or image, and the choice of resolution to render it at. */
import type { Size } from '@/features/canvas/model/types';

export interface Raster {
  image: HTMLCanvasElement | ImageBitmap;
  /** True when the source has no more detail, so a larger raster would look the same. */
  isFullDetail: boolean;
}

export const BYTES_PER_PIXEL = 4;

/** Widths grow in steps of √2, so a raster has at most twice the pixels the screen needs. */
const WIDTH_STEP = Math.SQRT2;
const MIN_WIDTH = 128;
/** Longest canvas side that every supported browser can allocate. */
const MAX_SIDE = 8192;

/**
 * The bitmap width for an element of `size` shown at `pixelsPerWorldUnit`. It is rounded up to a
 * bucket, so small zoom changes reuse the same raster, and limited to `maxPixels` in total.
 */
export function chooseRasterWidth(
  size: Size,
  pixelsPerWorldUnit: number,
  maxPixels: number,
): number {
  const aspect = size.width / size.height;
  const wanted = Math.max(1, (size.width * pixelsPerWorldUnit) / MIN_WIDTH);
  // The small tolerance keeps a width that is exactly on a bucket from rounding up to the next one.
  const step = Math.ceil(Math.log(wanted) / Math.log(WIDTH_STEP) - 1e-6);
  const bucket = MIN_WIDTH * WIDTH_STEP ** step;
  const limit = Math.min(Math.sqrt(maxPixels * aspect), MAX_SIDE, MAX_SIDE * aspect);
  return Math.max(1, Math.floor(Math.min(bucket, limit)));
}

/** Frees the bitmap memory now. Safari otherwise keeps canvases alive long after their last use. */
export function releaseRaster({ image }: Raster): void {
  if ('close' in image) {
    image.close();
  } else {
    image.width = 0;
    image.height = 0;
  }
}
