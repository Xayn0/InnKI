import type { Size } from '@/features/canvas/model/types';

export interface Raster {
  image: HTMLCanvasElement | ImageBitmap;

  isFullDetail: boolean;
}

export const BYTES_PER_PIXEL = 4;

const WIDTH_STEP = Math.SQRT2;
const MIN_WIDTH = 128;

const MAX_SIDE = 8192;

export function chooseRasterWidth(
  size: Size,
  pixelsPerWorldUnit: number,
  maxPixels: number,
): number {
  const aspect = size.width / size.height;
  const wanted = Math.max(1, (size.width * pixelsPerWorldUnit) / MIN_WIDTH);

  const step = Math.ceil(Math.log(wanted) / Math.log(WIDTH_STEP) - 1e-6);
  const bucket = MIN_WIDTH * WIDTH_STEP ** step;
  const limit = Math.min(Math.sqrt(maxPixels * aspect), MAX_SIDE, MAX_SIDE * aspect);
  return Math.max(1, Math.floor(Math.min(bucket, limit)));
}

export function releaseRaster({ image }: Raster): void {
  if ('close' in image) {
    image.close();
  } else {
    image.width = 0;
    image.height = 0;
  }
}
