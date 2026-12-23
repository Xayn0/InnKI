/**
 * The raster provider behind PDF pages and images: answers immediately with the best bitmap it
 * has and renders a sharper one in the background. One instance serves every open canvas, so they
 * share bitmaps and a single memory budget.
 *
 * The bitmap of a whole page is limited in size. When zoomed in further, sharp tiles of the part on
 * screen go on top of it (DetailTiles.ts).
 */
import type { RasterElement, RasterProvider } from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import { DetailTiles, type RenderTile } from './DetailTiles';
import { BYTES_PER_PIXEL, chooseRasterWidth, type Raster } from './raster';
import { RasterCache } from './RasterCache';
import { RenderQueue } from './RenderQueue';

/** 48 MB per bitmap. iPad Safari refuses canvases above 16.7 megapixels. */
const MAX_RASTER_PIXELS = 12_000_000;
/** 128 MB. With the tiles, 192 MB in total; iPads close tabs that hold much more. */
const MAX_CACHE_PIXELS = 32_000_000;

export interface RasterRenderers {
  renderWhole(element: RasterElement, width: number, signal: AbortSignal): Promise<Raster>;
  renderTile: RenderTile;
}

export interface BackgroundRasterProvider extends RasterProvider {
  /** Try sources again that failed too often, for example after coming back online. */
  retryFailed(): void;
}

export function createRasterProvider({
  renderWhole,
  renderTile,
}: RasterRenderers): BackgroundRasterProvider {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const cache = new RasterCache(MAX_CACHE_PIXELS * BYTES_PER_PIXEL);
  const queue = new RenderQueue({
    render: ({ element, width }, signal) => renderWhole(element, width, signal),
    onRendered: ({ key, width }, raster) => {
      cache.add(key, width, raster);
      notify();
    },
    onGivenUp: notify,
    onDropped: notify,
  });
  const tiles = new DetailTiles(renderTile, notify);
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

  /**
   * The width to render a whole element at. Sharing the budget keeps everything in view cached at
   * once. Otherwise bitmaps in view would evict each other and be rendered again forever.
   */
  function wholeWidth(element: RasterElement, pixelsPerWorldUnit: number): number {
    const inView = markInView(rasterKey(element));
    const maxPixels = Math.min(MAX_RASTER_PIXELS, MAX_CACHE_PIXELS / inView);
    return chooseRasterWidth(element, pixelsPerWorldUnit, maxPixels);
  }

  return {
    getRaster(element, pixelsPerWorldUnit) {
      const key = rasterKey(element);
      const width = wholeWidth(element, pixelsPerWorldUnit);
      const cached = cache.find(key, width);
      queue.noteRedraw();
      if (!cached?.isSharp) {
        queue.request({ key, element, width }, { hasFallback: cached !== null });
      }
      return cached?.image ?? null;
    },
    getDetails(element, visible, pixelsPerWorldUnit) {
      const screenWidth = Math.floor(element.width * pixelsPerWorldUnit);
      const isWholeSharp = wholeWidth(element, pixelsPerWorldUnit) >= screenWidth;
      // An image has a fixed resolution, so tiles would hardly add anything.
      if (isWholeSharp || element.type === 'image') {
        tiles.noteRedraw();
        return [];
      }
      return tiles
        .find(element, visible, pixelsPerWorldUnit)
        .map(({ raster, area }) => ({ image: raster.image, area }));
    },
    hasFailed(element) {
      return queue.hasGivenUp(rasterKey(element));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    retryFailed() {
      queue.forgetFailures();
      tiles.retryFailed();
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
