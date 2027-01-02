import { intersection, rectBottom, rectCenter, rectRight } from '../model/geometry';
import type { Rect } from '../model/types';
import type { DisplayItem } from './displayList';
import { applyProjection, type Projection } from './projection';
import { getRasterProvider, type RasterDetail, type RasterElement } from './rasterProviders';

type RasterItem = DisplayItem<RasterElement>;

const PAGE_COLOR = '#ffffff';
const PAGE_EDGE_COLOR = 'rgb(128 128 128 / 0.35)';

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
    const itemScale = item.scale ?? 1;
    const effectiveScale = projection.scale * itemScale;
    const provider = getRasterProvider(element.type);
    applyProjection(context, projection, at, itemScale);
    context.globalAlpha = opacity;
    const raster = provider?.getRaster(element, effectiveScale);

    if (element.type === 'pdf-page' || !raster) paintSheet(context, element, effectiveScale);

    const visible = visiblePart(context.canvas, projection, item);
    if (raster) {
      context.drawImage(raster, 0, 0, element.width, element.height);
      const details = visible && provider?.getDetails?.(element, visible, effectiveScale);
      if (details) paintDetails(context, projection, item, details);
    } else if (visible && provider?.hasFailed?.(element)) {
      paintFailure(context, element, visible);
    }
  }
  context.globalAlpha = 1;
}

function visiblePart(
  canvas: HTMLCanvasElement,
  { originX, originY, scale }: Projection,
  { element, at, scale: itemScale = 1 }: RasterItem,
): Rect | null {
  const effectiveScale = scale * itemScale;
  const onCanvas = {
    x: (originX - at.x) / itemScale,
    y: (originY - at.y) / itemScale,
    width: canvas.width / effectiveScale,
    height: canvas.height / effectiveScale,
  };
  return intersection(onCanvas, { x: 0, y: 0, width: element.width, height: element.height });
}

function paintDetails(
  context: CanvasRenderingContext2D,
  { originX, originY, scale }: Projection,
  { at, scale: itemScale = 1 }: RasterItem,
  details: readonly RasterDetail[],
): void {
  const effectiveScale = scale * itemScale;
  const originLeft = Math.round((at.x - originX) * scale);
  const originTop = Math.round((at.y - originY) * scale);
  context.setTransform(1, 0, 0, 1, originLeft, originTop);
  for (const { image, area } of details) {
    const left = Math.round(area.x * effectiveScale);
    const top = Math.round(area.y * effectiveScale);
    const right = Math.round(rectRight(area) * effectiveScale);
    const bottom = Math.round(rectBottom(area) * effectiveScale);
    context.drawImage(image, left, top, right - left, bottom - top);
  }
}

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
