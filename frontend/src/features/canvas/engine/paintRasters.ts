/** Paints PDF pages and images, whose bitmaps come from the registered raster providers. */
import { intersection, rectBottom, rectCenter, rectRight } from '../model/geometry';
import type { Rect } from '../model/types';
import type { DisplayItem } from './displayList';
import { applyProjection, type Projection } from './projection';
import { getRasterProvider, type RasterDetail, type RasterElement } from './rasterProviders';

type RasterItem = DisplayItem<RasterElement>;

/** Pages are white in every theme, like the PDF itself. */
const PAGE_COLOR = '#ffffff';
const PAGE_EDGE_COLOR = 'rgb(128 128 128 / 0.35)';
/** Gray, so that a page that failed also stands out where its message is too small to read. */
const FAILED_SHEET_COLOR = '#f1f1ef';
const FAILURE_TEXT_COLOR = '#6b6a66';
const FAILURE_FONT_SIZE = 20;

export function isRasterItem(item: DisplayItem): item is RasterItem {
  return item.element.type === 'pdf-page' || item.element.type === 'image';
}

export function paintRasters(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly RasterItem[],
): void {
  for (const item of items) {
    const { element, opacity, at } = item;
    const provider = getRasterProvider(element.type);
    applyProjection(context, projection, at);
    context.globalAlpha = opacity;
    const raster = provider?.getRaster(element, projection.scale);
    // Pages always have a sheet of paper underneath; for an image it is only a placeholder.
    if (element.type === 'pdf-page' || !raster) paintSheet(context, element, projection.scale);

    const visible = visiblePart(context.canvas, projection, item);
    if (raster) {
      context.drawImage(raster, 0, 0, element.width, element.height);
      const details = visible && provider?.getDetails?.(element, visible, projection.scale);
      if (details) paintDetails(context, projection, item, details);
    } else if (visible && provider?.hasFailed?.(element)) {
      paintFailure(context, element, visible);
    }
  }
  context.globalAlpha = 1;
}

/** The part of an element that is on the canvas, relative to the element. */
function visiblePart(
  canvas: HTMLCanvasElement,
  { originX, originY, scale }: Projection,
  { element, at }: RasterItem,
): Rect | null {
  const onCanvas = {
    x: originX - at.x,
    y: originY - at.y,
    width: canvas.width / scale,
    height: canvas.height / scale,
  };
  return intersection(onCanvas, { x: 0, y: 0, width: element.width, height: element.height });
}

/**
 * Aligned to whole device pixels, so that details made for this zoom level are not resampled and
 * adjacent ones have no seam between them.
 */
function paintDetails(
  context: CanvasRenderingContext2D,
  { originX, originY, scale }: Projection,
  { at }: RasterItem,
  details: readonly RasterDetail[],
): void {
  const originLeft = Math.round((at.x - originX) * scale);
  const originTop = Math.round((at.y - originY) * scale);
  context.setTransform(1, 0, 0, 1, originLeft, originTop);
  for (const { image, area } of details) {
    const left = Math.round(area.x * scale);
    const top = Math.round(area.y * scale);
    const right = Math.round(rectRight(area) * scale);
    const bottom = Math.round(rectBottom(area) * scale);
    context.drawImage(image, left, top, right - left, bottom - top);
  }
}

/**
 * Tells the user that nothing will appear here; an empty sheet looks like one still loading. The
 * message is centered in the visible part, so it is also seen when zoomed in.
 */
function paintFailure(
  context: CanvasRenderingContext2D,
  { type, width, height }: RasterElement,
  visible: Rect,
): void {
  const { x, y } = rectCenter(visible);
  const fontSize = Math.min(FAILURE_FONT_SIZE, visible.width / 40);
  const subject = type === 'pdf-page' ? 'page' : 'image';
  context.save();
  context.fillStyle = FAILED_SHEET_COLOR;
  context.fillRect(0, 0, width, height);
  context.fillStyle = FAILURE_TEXT_COLOR;
  context.font = `${fontSize}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.fillText(`This ${subject} could not be displayed.`, x, y);
  context.fillText('Reload InnKI to try again.', x, y + 1.5 * fontSize);
  context.restore();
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
