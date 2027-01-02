import { blockSource } from '@/features/blocks';
import type { CanvasSnapshot, SnapshotOptions } from '../api';
import type { DisplayItem } from '../engine/displayList';
import { isMarkItem, paintMarks, type MarkItem } from '../engine/paintMarks';
import { isRasterItem, paintRasters } from '../engine/paintRasters';
import { inkOnWhite } from '../engine/palette';
import { applyProjection, type Projection } from '../engine/projection';
import { prepareStrokePaths, strokePath } from '../engine/strokePath';
import {
  NOTE_FONT_SIZE,
  NOTE_LINE_HEIGHT,
  NOTE_MAX_WIDTH,
  notePosition,
} from '../model/annotation';
import type { BlockElement, Point, Rect, Size } from '../model/types';
import type { SceneState } from '../state/sceneStore';
import { TEXT_LINE_HEIGHT } from '../text/textMarkup';
import { extraInkPx } from './inkWeight';
import { paintRegionTags, paintRuler } from './overlay';
import { snapshotItems } from './snapshotItems';
import { waitForRasters } from './waitForRasters';

const MAX_SCALE = 3;
const FONT = 'system-ui, sans-serif';
const BLOCK_COLOR = '#6e56cf';
const BLOCK_BG = 'rgba(110, 86, 207, 0.04)';
const BLOCK_TEXT_COLOR = '#1e293b';
const WEBP_QUALITY = 0.92;

export function snapshotSize(region: Rect, maxSidePx: number): Size & { scale: number } {
  const longest = Math.max(region.width, region.height, 1);
  const scale = Math.min(MAX_SCALE, maxSidePx / longest);
  return {
    scale,
    width: Math.max(1, Math.round(region.width * scale)),
    height: Math.max(1, Math.round(region.height * scale)),
  };
}

export async function renderSnapshot(
  { scene, preview }: Pick<SceneState, 'scene' | 'preview'>,
  region: Rect,
  { maxSidePx, showRuler, regionTags }: SnapshotOptions,
): Promise<CanvasSnapshot> {
  const { scale, width, height } = snapshotSize(region, maxSidePx);
  const items = snapshotItems(scene, preview, region);
  const rasters = items.filter(isRasterItem);
  await Promise.all([
    waitForRasters(
      rasters.map((item) => item.element),
      scale,
    ),
    prepareStrokePaths(
      items.flatMap(({ element }) => (element.type === 'stroke' ? [element] : [])),
    ),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);

  const projection: Projection = { originX: region.x, originY: region.y, scale };
  paintRasters(context, projection, rasters);
  for (const item of items) paintHtmlContent(context, projection, item);
  const marks = items.filter(isMarkItem);
  paintMarks(context, projection, marks, inkOnWhite);
  strengthenInk(context, projection, marks);
  if (showRuler) paintRuler(context, width, height);
  if (regionTags?.length) paintRegionTags(context, regionTags, projection, { width, height });

  const { imageBase64, mediaType } = await encodeSnapshot(canvas, rasters.length > 0);

  canvas.width = 0;
  return {
    imageBase64,
    mediaType,
    worldRect: region,
    widthPx: width,
    heightPx: height,
  };
}

function strengthenInk(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly MarkItem[],
): void {
  context.lineJoin = 'round';
  for (const { element, at, opacity } of items) {
    if (element.type !== 'stroke' || element.tool !== 'pen') continue;
    const extra = extraInkPx(element, projection.scale);
    if (extra === 0) continue;
    applyProjection(context, projection, at);
    context.globalAlpha = element.opacity !== undefined ? opacity * element.opacity : opacity;
    context.strokeStyle = inkOnWhite(element.color);
    context.lineWidth = extra / projection.scale;
    context.stroke(strokePath(element));
  }
  context.globalAlpha = 1;
}

function paintHtmlContent(
  context: CanvasRenderingContext2D,
  projection: Projection,
  { element, at }: DisplayItem,
): void {
  applyProjection(context, projection, at);
  if (element.type === 'block') {
    paintBlockPreview(context, projection, element);
  } else if (element.type === 'text') {
    context.fillStyle = inkOnWhite(element.color);
    context.font = `${element.fontSize}px ${FONT}`;
    const lineHeight = element.fontSize * TEXT_LINE_HEIGHT;
    paintText(context, element.text, { x: 0, y: 0 }, element.width, lineHeight);
  } else if (element.type === 'annotation' && element.note) {
    context.fillStyle = inkOnWhite(element.color);
    const scale = element.scale ?? 1;
    const [maxWidth, lineHeight] = [NOTE_MAX_WIDTH * scale, NOTE_LINE_HEIGHT * scale];
    context.font = `${NOTE_FONT_SIZE * scale}px ${FONT}`;
    paintText(context, element.note, notePosition(element), maxWidth, lineHeight);
  }
}

function paintBlockPreview(
  context: CanvasRenderingContext2D,
  projection: Projection,
  element: BlockElement,
): void {
  const unit = Math.max(1, 1 / projection.scale);
  context.fillStyle = BLOCK_BG;
  context.fillRect(0, 0, element.width, element.height);
  context.strokeStyle = BLOCK_COLOR;
  context.lineWidth = 1.5 * unit;
  context.strokeRect(0, 0, element.width, element.height);

  const pad = Math.min(10 * unit, element.width * 0.1, element.height * 0.15);
  const maxWidth = element.width - pad * 2;
  const maxBottom = element.height - pad;
  if (maxWidth <= 2 || maxBottom <= pad) return;

  const blockScale = element.scale ?? 1;
  const bodySize = Math.max(13 * blockScale, 11 * unit);
  const titleSize = Math.max(14 * blockScale, 12 * unit);
  const lineHeight = bodySize * 1.35;

  context.save();
  context.beginPath();
  context.rect(pad, pad, maxWidth, Math.max(0, maxBottom - pad));
  context.clip();
  context.textBaseline = 'top';

  let y = pad;
  const title = element.data.title?.trim();
  if (title) {
    context.fillStyle = BLOCK_COLOR;
    context.font = `700 ${titleSize}px ${FONT}`;
    context.fillText(title, pad, y, maxWidth);
    y += titleSize * 1.4;
  }

  const body = blockSource(element.data).trim();
  if (body && y < maxBottom) {
    context.fillStyle = BLOCK_TEXT_COLOR;
    context.font = `${bodySize}px ${FONT}`;
    paintWrappedPreview(context, body, pad, y, maxWidth, maxBottom, lineHeight);
  }
  context.restore();
}

function paintWrappedPreview(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  startY: number,
  maxWidth: number,
  maxBottom: number,
  lineHeight: number,
): void {
  const lines: string[] = [];
  const maxLines = Math.max(1, Math.floor((maxBottom - startY) / lineHeight));
  let truncated = false;

  for (const rawParagraph of text.split('\n')) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) continue;
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
        if (lines.length >= maxLines) {
          truncated = true;
          break;
        }
      } else {
        line = candidate;
      }
    }
    if (truncated) break;
    if (line) {
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
      lines.push(line);
    }
  }

  let y = startY;
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!;
    const content = truncated && i === lines.length - 1 ? `${raw}…` : raw;
    context.fillText(content, x, y, maxWidth);
    y += lineHeight;
  }
}

function paintText(
  context: CanvasRenderingContext2D,
  text: string,
  at: Point,
  maxWidth: number,
  lineHeight: number,
): void {
  context.textBaseline = 'middle';
  let y = at.y + lineHeight / 2;
  const printLine = (line: string) => {
    context.fillText(line, at.x, y);
    y += lineHeight;
  };
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const longer = line ? `${line} ${word}` : word;

      if (line && context.measureText(longer).width > maxWidth + 1) {
        printLine(line);
        line = word;
      } else {
        line = longer;
      }
    }
    printLine(line);
  }
}

async function encodeSnapshot(
  canvas: HTMLCanvasElement,
  hasRasters: boolean,
): Promise<{ imageBase64: string; mediaType: CanvasSnapshot['mediaType'] }> {
  let mediaType: CanvasSnapshot['mediaType'] = hasRasters ? 'image/webp' : 'image/png';
  let blob = await canvasToBlob(canvas, mediaType, hasRasters ? WEBP_QUALITY : undefined);
  if (hasRasters && (!blob || blob.type !== 'image/webp')) {
    mediaType = 'image/png';
    if (!blob || blob.type !== 'image/png') {
      blob = await canvasToBlob(canvas, 'image/png');
    }
  }
  if (!blob) throw new Error('The canvas could not be exported as an image.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Reading the image failed.'));
    reader.readAsDataURL(blob);
  });
  return { imageBase64: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mediaType: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mediaType, quality));
}
