/**
 * Rendered bitmaps at several resolutions per source, within a memory budget. The least recently
 * used bitmaps are released first.
 */
import { BYTES_PER_PIXEL, releaseRaster, type Raster } from './raster';

interface CacheEntry {
  key: string;
  /** The requested width. The bitmap itself is smaller when the source has less detail. */
  width: number;
  raster: Raster;
  bytes: number;
}

export interface CachedRaster {
  image: Raster['image'];
  /** False when the bitmap should be replaced by one rendered for the requested width. */
  isSharp: boolean;
}

/** Shrinking a bitmap by more than this makes thin lines shimmer, so a smaller one is better. */
const MAX_DOWNSCALE = 2;

export class RasterCache {
  /** Least recently used first. */
  private readonly entries = new Set<CacheEntry>();
  private readonly entriesByKey = new Map<string, CacheEntry[]>();
  private readonly maxBytes: number;
  private bytes = 0;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
  }

  /** The best available bitmap: the smallest that is wide enough, otherwise the widest. */
  find(key: string, width: number): CachedRaster | null {
    let best: CacheEntry | null = null;
    for (const entry of this.entriesByKey.get(key) ?? []) {
      if (!best || isBetter(entry, best, width)) best = entry;
    }
    if (!best) return null;

    this.entries.delete(best);
    this.entries.add(best);
    const isLargeEnough = best.width >= width || best.raster.isFullDetail;
    return {
      image: best.raster.image,
      isSharp: isLargeEnough && best.raster.image.width <= width * MAX_DOWNSCALE,
    };
  }

  add(key: string, width: number, raster: Raster): void {
    const bytes = raster.image.width * raster.image.height * BYTES_PER_PIXEL;
    const entry: CacheEntry = { key, width, raster, bytes };
    this.entries.add(entry);
    this.entriesByKey.set(key, [...(this.entriesByKey.get(key) ?? []), entry]);
    this.bytes += bytes;

    for (const oldest of this.entries) {
      if (this.bytes <= this.maxBytes || oldest === entry) return;
      this.remove(oldest);
    }
  }

  private remove(entry: CacheEntry): void {
    const siblings = this.entriesByKey.get(entry.key) ?? [];
    this.entriesByKey.set(
      entry.key,
      siblings.filter((sibling) => sibling !== entry),
    );
    this.entries.delete(entry);
    this.bytes -= entry.bytes;
    releaseRaster(entry.raster);
  }
}

function isBetter(candidate: CacheEntry, current: CacheEntry, width: number): boolean {
  if (current.width < width) return candidate.width > current.width;
  return candidate.width >= width && candidate.width < current.width;
}
