/**
 * The raster provider behind PDF pages and images: answers immediately with the best bitmap it
 * has and renders a sharper one in the background. One instance serves every open canvas, so they
 * share bitmaps and a single memory budget.
 */
import type { RasterElement, RasterProvider } from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import { BYTES_PER_PIXEL, chooseRasterWidth, type Raster } from './raster';
import { RasterCache } from './RasterCache';
import { RenderQueue } from './RenderQueue';

/** 48 MB per bitmap. iPad Safari refuses canvases above 16.7 megapixels. */
const MAX_RASTER_PIXELS = 12_000_000;
/** Room for four full-size bitmaps. iPads close tabs that hold much more. */
const MAX_CACHE_PIXELS = 48_000_000;

export type RenderRaster = (
  element: RasterElement,
  width: number,
  signal: AbortSignal,
) => Promise<Raster>;

export interface BackgroundRasterProvider extends RasterProvider {
  /** Try sources again that failed too often, for example after coming back online. */
  retryFailed(): void;
}

export function createRasterProvider(renderRaster: RenderRaster): BackgroundRasterProvider {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const cache = new RasterCache(MAX_CACHE_PIXELS * BYTES_PER_PIXEL);
  const queue = new RenderQueue({
    render: ({ element, width }, signal) => renderRaster(element, width, signal),
    onRendered: ({ key, width }, raster) => {
      cache.add(key, width, raster);
      notify();
    },
    onDropped: notify,
  });
  const drawnInFrame = new Set<string>();
  let previousFrameCount = 0;

  /**
   * Marks a source as in view and returns how many are. A frame draws its elements one by one, so
   * the count of the previous frame stands in until the current one is complete.
   */
  function markInView(key: string): number {
    if (drawnInFrame.size === 0) {
      setTimeout(() => {
        previousFrameCount = drawnInFrame.size;
        drawnInFrame.clear();
      });
    }
    drawnInFrame.add(key);
    return Math.max(previousFrameCount, drawnInFrame.size);
  }

  return {
    getRaster(element, pixelsPerWorldUnit) {
      const key = rasterKey(element);
      // Sharing the budget keeps everything in view cached at once. Otherwise bitmaps in view would
      // evict each other and be rendered again forever.
      const maxPixels = Math.min(MAX_RASTER_PIXELS, MAX_CACHE_PIXELS / markInView(key));
      const width = chooseRasterWidth(element, pixelsPerWorldUnit, maxPixels);
      const cached = cache.find(key, width);
      queue.noteRedraw();
      if (!cached?.isSharp) {
        queue.request({ key, element, width }, { hasFallback: cached !== null });
      }
      return cached?.image ?? null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    retryFailed() {
      queue.forgetFailures();
      notify();
    },
  };
}

function rasterKey(element: RasterElement): string {
  switch (element.type) {
    case 'pdf-page':
      return `${element.assetId}#${element.pageNumber}`;
    case 'image':
      return element.assetId;
    default:
      return assertNever(element);
  }
}
