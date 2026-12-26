import type { Raster } from './raster';
import { RasterStore, type StoredRaster } from './RasterStore';

interface CacheEntry extends StoredRaster {
  width: number;
}

export interface CachedRaster {
  image: Raster['image'];

  isSharp: boolean;
}

const MAX_DOWNSCALE = 2;

export class RasterCache {
  private readonly store: RasterStore<CacheEntry>;

  constructor(maxBytes: number) {
    this.store = new RasterStore(maxBytes);
  }

  find(key: string, width: number): CachedRaster | null {
    let best: CacheEntry | null = null;
    for (const entry of this.store.entriesFor(key)) {
      if (!best || isBetter(entry, best, width)) best = entry;
    }
    if (!best) return null;

    this.store.touch(best);
    const isLargeEnough = best.width >= width || best.raster.isFullDetail;
    return {
      image: best.raster.image,
      isSharp: isLargeEnough && best.raster.image.width <= width * MAX_DOWNSCALE,
    };
  }

  add(key: string, width: number, raster: Raster): void {
    this.store.add({ key, width, raster });
  }
}

function isBetter(candidate: CacheEntry, current: CacheEntry, width: number): boolean {
  if (current.width < width) return candidate.width > current.width;
  return candidate.width >= width && candidate.width < current.width;
}
