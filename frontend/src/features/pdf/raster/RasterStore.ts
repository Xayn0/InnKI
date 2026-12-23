/** Bitmaps within a memory budget. The least recently used ones are released first. */
import { BYTES_PER_PIXEL, releaseRaster, type Raster } from './raster';

export interface StoredRaster {
  /** Identifies the source. One source can have several bitmaps. */
  key: string;
  raster: Raster;
}

export class RasterStore<Entry extends StoredRaster> {
  /** Least recently used first. */
  private readonly entries = new Map<Entry, { usedAt: number }>();
  private readonly entriesByKey = new Map<string, Entry[]>();
  private readonly maxBytes: number;
  private readonly keepMs: number;
  private bytes = 0;

  /** Bitmaps used within the last `keepMs` are never released, even when over budget. */
  constructor(maxBytes: number, keepMs = 0) {
    this.maxBytes = maxBytes;
    this.keepMs = keepMs;
  }

  entriesFor(key: string): readonly Entry[] {
    return this.entriesByKey.get(key) ?? [];
  }

  /** Marks an entry as just used. */
  touch(entry: Entry): void {
    this.entries.delete(entry);
    this.entries.set(entry, { usedAt: performance.now() });
  }

  /** Releases older bitmaps to make room. The new one stays, even if it alone is over budget. */
  add(entry: Entry): void {
    this.touch(entry);
    this.entriesByKey.set(entry.key, [...this.entriesFor(entry.key), entry]);
    this.bytes += sizeInBytes(entry);

    const now = performance.now();
    for (const [oldest, { usedAt }] of this.entries) {
      if (this.bytes <= this.maxBytes || oldest === entry || now - usedAt < this.keepMs) return;
      this.remove(oldest);
    }
  }

  private remove(entry: Entry): void {
    this.entries.delete(entry);
    const siblings = this.entriesFor(entry.key).filter((sibling) => sibling !== entry);
    if (siblings.length > 0) this.entriesByKey.set(entry.key, siblings);
    else this.entriesByKey.delete(entry.key);
    this.bytes -= sizeInBytes(entry);
    releaseRaster(entry.raster);
  }
}

function sizeInBytes({ raster }: StoredRaster): number {
  return raster.image.width * raster.image.height * BYTES_PER_PIXEL;
}
