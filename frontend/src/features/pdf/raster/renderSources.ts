import type { PDFPageProxy } from 'pdfjs-dist';
import type { Rect } from '@/features/canvas/model/types';
import { releaseRaster, type Raster } from './raster';

export interface PageRenderSize {
  width: number;

  region?: Rect;
}

export async function renderPdfPage(
  page: PDFPageProxy,
  { width, region }: PageRenderSize,
  signal: AbortSignal,
): Promise<Raster> {
  signal.throwIfAborted();
  const viewport = page.getViewport({
    scale: width / page.getViewport({ scale: 1 }).width,
    offsetX: -(region?.x ?? 0),
    offsetY: -(region?.y ?? 0),
  });
  const canvas = document.createElement('canvas');
  canvas.width = region?.width ?? width;
  canvas.height = region?.height ?? Math.max(1, Math.round(viewport.height));
  const raster: Raster = { image: canvas, isFullDetail: false };

  const task = page.render({ canvas, viewport });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel);
  try {
    await task.promise;
    return raster;
  } catch (error) {
    releaseRaster(raster);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);

    page.cleanup();
  }
}

export async function renderImage(file: Blob, width: number): Promise<Raster> {
  const original = await createImageBitmap(file);
  if (original.width <= width) return { image: original, isFullDetail: true };
  try {
    const image = await createImageBitmap(original, {
      resizeWidth: width,
      resizeHeight: Math.max(1, Math.round((original.height * width) / original.width)),
      resizeQuality: 'high',
    });
    return { image, isFullDetail: false };
  } finally {
    original.close();
  }
}
