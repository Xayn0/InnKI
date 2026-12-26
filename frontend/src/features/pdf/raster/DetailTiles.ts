import { rectsIntersect } from '@/features/canvas/model/geometry';
import type { PdfPageElement, Rect } from '@/features/canvas/model/types';
import { BYTES_PER_PIXEL, type Raster } from './raster';
import { RasterStore, type StoredRaster } from './RasterStore';
import { RenderQueue, type RenderRequest } from './RenderQueue';
import { tileArea, tilesAround, type Tile } from './tiles';

const MAX_BYTES = 16_000_000 * BYTES_PER_PIXEL;

const KEEP_MS = 300;

export type RenderTile = (page: PdfPageElement, tile: Tile, signal: AbortSignal) => Promise<Raster>;

interface TileRequest extends RenderRequest {
  element: PdfPageElement;
  tile: Tile;
}

interface StoredTile extends StoredRaster {
  tile: Tile;
  area: Rect;
}

export class DetailTiles {
  private readonly store = new RasterStore<StoredTile>(MAX_BYTES, KEEP_MS);
  private readonly queue: RenderQueue<TileRequest>;

  constructor(render: RenderTile, onChange: () => void) {
    this.queue = new RenderQueue({
      render: ({ element, tile }, signal) => render(element, tile, signal),
      onRendered: ({ element, tile }, raster) => {
        this.store.add({ key: pageKey(element), tile, area: tileArea(tile), raster });
        onChange();
      },
      onGivenUp: onChange,
      onDropped: onChange,
    });
  }

  noteRedraw(): void {
    this.queue.noteRedraw();
  }

  find(page: PdfPageElement, visible: Rect, scale: number): StoredTile[] {
    this.queue.noteRedraw();
    const key = pageKey(page);
    const stored = this.store.entriesFor(key);
    const storedById = new Map(stored.map((entry) => [entry.tile.id, entry]));
    const missing: Tile[] = [];
    for (const tile of tilesAround(page, visible, scale)) {
      const entry = storedById.get(tile.id);
      if (entry) this.store.touch(entry);
      else missing.push(tile);
    }
    if (missing.length > 0) this.request(page, missing, scale);

    const inView = stored.filter(({ area }) => rectsIntersect(area, visible));
    const current = inView.filter(({ tile }) => tile.scale === scale);
    if (!missing.some((tile) => rectsIntersect(tileArea(tile), visible))) return current;

    const gapFillers = inView.filter(({ tile }) => tile.scale !== scale);
    gapFillers.sort((a, b) => a.tile.scale - b.tile.scale);
    return [...gapFillers, ...current];
  }

  private request(page: PdfPageElement, tiles: readonly Tile[], scale: number): void {
    const key = pageKey(page);

    this.queue.cancelWhere(({ element, tile }) => pageKey(element) === key && tile.scale !== scale);
    for (const tile of tiles) {
      const request = { key: `${key}@${tile.id}`, element: page, width: tile.region.width, tile };
      this.queue.request(request, { hasFallback: true });
    }
  }

  retryFailed(): void {
    this.queue.forgetFailures();
  }
}

function pageKey({ assetId, pageNumber }: PdfPageElement): string {
  return `${assetId}#${pageNumber}`;
}
