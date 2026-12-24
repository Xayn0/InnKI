/**
 * Renders a world region to an image for the AI's vision input.
 *
 * The goal is legibility, not fidelity: always dark ink on plain white, whatever the theme, thin
 * lines a little bolder, and no dots or grid that could be mistaken for handwriting. Blocks are drawn as outlines labeled
 * with their element id, because the AI gets their text separately.
 */
import type { CanvasSnapshot } from '../api';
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
import type { Point, Rect, Size } from '../model/types';
import type { SceneState } from '../state/sceneStore';
import { TEXT_LINE_HEIGHT } from '../text/textMarkup';
import { extraInkPx } from './inkWeight';
import { snapshotItems } from './snapshotItems';
import { waitForRasters } from './waitForRasters';

/** Small selections are enlarged for the vision model, but not beyond what ink detail supports. */
const MAX_SCALE = 3;
const FONT = 'system-ui, sans-serif';
const BLOCK_COLOR = '#6e56cf';

/** Scale and pixel size of a snapshot whose longest side is at most `maxSidePx`. */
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
  { maxSidePx }: { maxSidePx: number },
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

  // PNG keeps line art sharp and small; photos and scans would make it huge.
  const mediaType = rasters.length > 0 ? 'image/jpeg' : 'image/png';
  const imageBase64 = await toBase64(canvas, mediaType);
  // Safari on iPads and iPhones frees the memory of a canvas late, and there is not much of it.
  canvas.width = 0;
  return {
    imageBase64,
    mediaType,
    worldRect: region,
    widthPx: width,
    heightPx: height,
  };
}

/** Draws thin lines and dots a little wider, see inkWeight.ts. */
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
    context.globalAlpha = opacity;
    context.strokeStyle = inkOnWhite(element.color);
    context.lineWidth = extra / projection.scale;
    context.stroke(strokePath(element));
  }
  context.globalAlpha = 1;
}

/** Stand-ins for what the HTML layer shows on screen: blocks, typed text and notes. */
function paintHtmlContent(
  context: CanvasRenderingContext2D,
  projection: Projection,
  { element, at }: DisplayItem,
): void {
  applyProjection(context, projection, at);
  if (element.type === 'block') {
    // In a picture of a large area, the outline and the id would be too fine to see.
    const unit = Math.max(1, 1 / projection.scale);
    context.strokeStyle = BLOCK_COLOR;
    context.lineWidth = 1.5 * unit;
    context.strokeRect(0, 0, element.width, element.height);
    context.fillStyle = BLOCK_COLOR;
    context.font = `600 ${14 * unit}px ${FONT}`;
    context.textBaseline = 'top';
    context.fillText(element.id, 8 * unit, 8 * unit, Math.max(1, element.width - 16 * unit));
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

/** Draws text with line breaks, wrapped at word boundaries to `maxWidth`. */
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
      // One unit of slack: the box was measured with a slightly different font renderer.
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

async function toBase64(canvas: HTMLCanvasElement, mediaType: string): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mediaType, 0.88));
  if (!blob) throw new Error('The canvas could not be exported as an image.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Reading the image failed.'));
    reader.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}
