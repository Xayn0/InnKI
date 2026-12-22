/** Paints PDF pages and images, whose bitmaps come from the registered raster providers. */
import type { DisplayItem } from './displayList';
import { applyProjection, type Projection } from './projection';
import { getRasterProvider, type RasterElement } from './rasterProviders';

type RasterItem = DisplayItem<RasterElement>;

/** Pages are white in every theme, like the PDF itself. */
const PAGE_COLOR = '#ffffff';
const PAGE_EDGE_COLOR = 'rgb(128 128 128 / 0.35)';

export function isRasterItem(item: DisplayItem): item is RasterItem {
  return item.element.type === 'pdf-page' || item.element.type === 'image';
}

export function paintRasters(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly RasterItem[],
): void {
  for (const { element, opacity, at } of items) {
    applyProjection(context, projection, at);
    context.globalAlpha = opacity;
    const raster = getRasterProvider(element.type)?.getRaster(element, projection.scale) ?? null;
    // Pages always have a sheet of paper underneath; for an image it is only a placeholder.
    if (element.type === 'pdf-page' || !raster) paintSheet(context, element, projection.scale);
    if (raster) context.drawImage(raster, 0, 0, element.width, element.height);
  }
  context.globalAlpha = 1;
}

function paintSheet(
  context: CanvasRenderingContext2D,
  { width, height }: RasterElement,
  scale: number,
): void {
  const edge = 1 / scale;
  context.fillStyle = PAGE_EDGE_COLOR;
  context.fillRect(-edge, -edge, width + 2 * edge, height + 2 * edge);
  context.fillStyle = PAGE_COLOR;
  context.fillRect(0, 0, width, height);
}
