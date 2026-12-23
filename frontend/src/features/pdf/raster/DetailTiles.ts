/**
 * Sharp tiles of the visible part of a page, for zoom levels at which the whole page would not fit
 * into one bitmap. They are rendered in the background; until then, tiles of the previous zoom
 * level or the bitmap of the whole page fill in.
 */
import { rectsIntersect } from '@/features/canvas/model/geometry';
import type { PdfPageElement, Rect } from '@/features/canvas/model/types';
import { BYTES_PER_PIXEL, type Raster } from './raster';
import { RasterStore, type StoredRaster } from './RasterStore';
import { RenderQueue, type RenderRequest } from './RenderQueue';
import { tileArea, tilesAround, type Tile } from './tiles';

/** 64 MB, which is about what the tiles in and around the view need on the largest iPad. */
const MAX_BYTES = 16_000_000 * BYTES_PER_PIXEL;
/**
 * Tiles wanted this recently are kept even when over budget, as a very large monitor needs more.
 * Otherwise tiles in view would evict each other and be rendered again forever.
 */
const KEEP_MS = 300;

export type RenderTile = (page: PdfPageElement, tile: Tile, signal: AbortSignal) => Promise<Raster>;

interface TileRequest extends RenderRequest {
  element: PdfPageElement;
  tile: Tile;
}

/** Stored under the key of its page. */
interface StoredTile extends StoredRaster {
  tile: Tile;
  area: Rect;
}

export class DetailTiles {
  private readonly store = new RasterStore<StoredTile>(MAX_BYTES, KEEP_MS);
  private readonly queue: RenderQueue<TileRequest>;

  /** `onChange` is called when canvases should ask again. */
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

  /** Call when a page is drawn that needs no tiles, so that renders for it can be cancelled. */
  noteRedraw(): void {
    this.queue.noteRedraw();
  }

  /** The available tiles for the `visible` part of the page, in the order to draw them. */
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
    // Tiles of other zoom levels fill the gaps. They are not touched, so they are released first.
    const gapFillers = inView.filter(({ tile }) => tile.scale !== scale);
    gapFillers.sort((a, b) => a.tile.scale - b.tile.scale);
    return [...gapFillers, ...current];
  }

  private request(page: PdfPageElement, tiles: readonly Tile[], scale: number): void {
    const key = pageKey(page);
    // While pinching, every frame has another zoom level. Only the last one is worth rendering.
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
