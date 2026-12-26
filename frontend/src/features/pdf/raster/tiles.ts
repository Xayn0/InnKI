import { inflateRect, intersection, rectCenter } from '@/features/canvas/model/geometry';
import type { Rect, Size } from '@/features/canvas/model/types';

export interface Tile {
  id: string;

  scale: number;

  region: Rect;
}

export const TILE_SIDE = 768;

const MARGIN = 256;

export function tilesAround(page: Size, visible: Rect, scale: number): Tile[] {
  const pagePixels = {
    x: 0,
    y: 0,
    width: Math.round(page.width * scale),
    height: Math.round(page.height * scale),
  };
  const wanted = intersection(inflateRect(scaleRect(visible, scale), MARGIN), pagePixels);
  if (!wanted) return [];

  const tiles: Tile[] = [];
  const firstColumn = Math.floor(wanted.x / TILE_SIDE);
  const firstRow = Math.floor(wanted.y / TILE_SIDE);
  for (let row = firstRow; row * TILE_SIDE < wanted.y + wanted.height; row += 1) {
    for (let column = firstColumn; column * TILE_SIDE < wanted.x + wanted.width; column += 1) {
      const x = column * TILE_SIDE;
      const y = row * TILE_SIDE;
      const width = Math.min(TILE_SIDE, pagePixels.width - x);
      const height = Math.min(TILE_SIDE, pagePixels.height - y);
      tiles.push({ id: `${scale}/${column},${row}`, scale, region: { x, y, width, height } });
    }
  }
  const center = rectCenter(wanted);
  const distanceToCenter = ({ region }: Tile) => {
    const { x, y } = rectCenter(region);
    return Math.hypot(x - center.x, y - center.y);
  };
  return tiles.sort((a, b) => distanceToCenter(a) - distanceToCenter(b));
}

export function tileArea({ scale, region }: Tile): Rect {
  return scaleRect(region, 1 / scale);
}

function scaleRect({ x, y, width, height }: Rect, factor: number): Rect {
  return { x: x * factor, y: y * factor, width: width * factor, height: height * factor };
}
