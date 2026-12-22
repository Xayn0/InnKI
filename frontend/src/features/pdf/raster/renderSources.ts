/** Renders the two raster sources, a PDF page and an image file, to a bitmap of a given width. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { releaseRaster, type Raster } from './raster';

/** Rejects when `signal` aborts. */
export async function renderPdfPage(
  page: PDFPageProxy,
  width: number,
  signal: AbortSignal,
): Promise<Raster> {
  signal.throwIfAborted();
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(viewport.height));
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
    // Drops the decoded fonts and images of the page, which can be far larger than the bitmap.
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
