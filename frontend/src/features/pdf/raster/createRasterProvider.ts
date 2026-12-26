import type { RasterElement, RasterProvider } from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import { DetailTiles, type RenderTile } from './DetailTiles';
import { BYTES_PER_PIXEL, chooseRasterWidth, type Raster } from './raster';
import { RasterCache } from './RasterCache';
import { RenderQueue } from './RenderQueue';

const MAX_RASTER_PIXELS = 12_000_000;

const MAX_CACHE_PIXELS = 32_000_000;

export interface RasterRenderers {
  renderWhole(element: RasterElement, width: number, signal: AbortSignal): Promise<Raster>;
  renderTile: RenderTile;
}

export interface BackgroundRasterProvider extends RasterProvider {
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
