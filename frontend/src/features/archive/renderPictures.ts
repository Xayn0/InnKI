/**
 * Renders document parts into PNG pictures using only the public canvas snapshot API.
 *
 * Produces both a faithful normal PNG (with readable block text and frames) and, whenever AI
 * content appears in the part, a second PNG that tints AI elements purple with dashed outlines and
 * grays out user content so authorship is immediately clear.
 */
import { blockSource } from '@/features/blocks';
import {
  occupiedAreas,
  rectsIntersect,
  rectUnion,
  renderSnapshot,
  sceneElements,
  type BlockElement,
  type CanvasElement,
  type CanvasSnapshot,
  type Rect,
  type SceneData,
  type TextElement,
} from '@/features/canvas';
import { findDocumentRegions } from './documentMarkdown';
import { PICTURE_SIDE_PX, type PicturePart } from './planPictures';

const BLOCK_FONT_SIZE = 13;
const BLOCK_FRAME_COLOR = '#c9c5bb';
const USER_COLOR = '#4b5563';
const USER_HIGHLIGHT = 'rgb(107 114 128 / 0.22)';
const AI_COLOR = '#a21caf';
const AI_HIGHLIGHT = 'rgb(192 38 211 / 0.28)';
const AI_FILL = 'rgba(162, 28, 175, 0.10)';
const LEGEND_HEIGHT = 32;
const LEGEND_BG = '#faf5ff';
const LEGEND_BORDER = '#e9d5ff';
const LEGEND_TEXT = 'AI-generated content: purple / dashed  ·  Your content: gray';

export type PictureMode = 'normal' | 'ai';

export interface RenderedPart {
  bounds: Rect;
  normal: Uint8Array;
  ai?: Uint8Array;
}

/**
 * Transforms a copy of `scene` for PNG export: blocks become readable text in the HTML layer so
 * user ink drawn over them stays on top, and in `ai` mode colors separate AI from user content.
 */
export function sceneForPicture(scene: SceneData, mode: PictureMode): SceneData {
  const elements: SceneData['elements'] = {};
  for (const [id, element] of Object.entries(scene.elements)) {
    elements[id] = transformElement(element, mode);
  }
  return { ...scene, elements };
}

/** A picture of a part of a document, with blocks as readable text. The document need not be open. */
export function renderPart(
  scene: SceneData,
  area: Rect,
  maxSidePx: number,
  mode: PictureMode = 'normal',
): Promise<CanvasSnapshot> {
  return renderSnapshot({ scene: sceneForPicture(scene, mode), preview: [] }, area, { maxSidePx });
}

/** Renders every planned part into PNG bytes. Returns empty when 2D canvas is unavailable (jsdom). */
export async function renderDocumentPictures(
  scene: SceneData,
  parts: readonly PicturePart[],
): Promise<RenderedPart[]> {
  if (parts.length === 0 || !canRenderCanvas()) return [];
  const rendered: RenderedPart[] = [];
  // Render one part at a time to keep peak memory small on tablets.
  for (const part of parts) {
    const normal = await renderPartPng(scene, part, 'normal');
    if (!normal) continue;
    const ai = part.hasAi ? ((await renderPartPng(scene, part, 'ai')) ?? undefined) : undefined;
    rendered.push({ bounds: part.bounds, normal, ai });
  }
  return rendered;
}

async function renderPartPng(
  scene: SceneData,
  part: PicturePart,
  mode: PictureMode,
): Promise<Uint8Array | null> {
  const snapshot = await renderPart(scene, part.bounds, PICTURE_SIDE_PX, mode);

  const bitmap = await decodeSnapshot(snapshot.imageBase64, snapshot.mediaType);
  const headerHeight = mode === 'ai' ? LEGEND_HEIGHT : 0;
  const canvas = document.createElement('canvas');
  canvas.width = snapshot.widthPx;
  canvas.height = snapshot.heightPx + headerHeight;

  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    canvas.width = 0;
    return null;
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, headerHeight, snapshot.widthPx, snapshot.heightPx);
  bitmap.close();

  const scaleX = snapshot.widthPx / Math.max(part.bounds.width, 1);
  const scaleY = snapshot.heightPx / Math.max(part.bounds.height, 1);
  const toCanvas = (rect: Rect): Rect => ({
    x: (rect.x - part.bounds.x) * scaleX,
    y: (rect.y - part.bounds.y) * scaleY + headerHeight,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  });

  drawBlockFrames(context, scene, part.bounds, toCanvas, mode);
  if (mode === 'ai') {
    drawAiHighlights(context, scene, part.bounds, toCanvas);
    drawLegend(context, canvas.width);
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

function transformElement(element: CanvasElement, mode: PictureMode): CanvasElement {
  if (element.type === 'block') {
    return blockAsText(element, mode);
  }
  if (mode === 'normal') return element;

  const color = element.author === 'ai' ? AI_COLOR : USER_COLOR;
  if (element.type === 'stroke') {
    const strokeColor =
      element.tool === 'highlighter'
        ? element.author === 'ai'
          ? AI_HIGHLIGHT
          : USER_HIGHLIGHT
        : color;
    return { ...element, color: strokeColor };
  }
  if (element.type === 'text' || element.type === 'annotation') {
    return { ...element, color };
  }
  return element;
}

function blockAsText(block: BlockElement, mode: PictureMode): TextElement {
  const source = blockSource(block.data);
  const text = block.data.title ? `${block.data.title}\n${source}` : source;
  return {
    id: block.id,
    type: 'text',
    author: block.author,
    createdAt: block.createdAt,
    x: block.x + 8,
    y: block.y + 6,
    width: Math.max(1, block.width - 16),
    height: Math.max(1, block.height - 12),
    text,
    fontSize: BLOCK_FONT_SIZE * (block.scale ?? 1),
    color: mode === 'ai' ? (block.author === 'ai' ? AI_COLOR : USER_COLOR) : 'ink.default',
  };
}

function drawBlockFrames(
  context: CanvasRenderingContext2D,
  scene: SceneData,
  region: Rect,
  toCanvas: (rect: Rect) => Rect,
  mode: PictureMode,
): void {
  context.save();
  context.strokeStyle = BLOCK_FRAME_COLOR;
  context.lineWidth = 1;
  for (const element of sceneElements(scene)) {
    if (element.type !== 'block') continue;
    if (mode === 'ai' && element.author === 'ai') continue;
    if (!rectsIntersect(element, region)) continue;
    const box = toCanvas(element);
    context.strokeRect(box.x, box.y, box.width, box.height);
  }
  context.restore();
}

function drawAiHighlights(
  context: CanvasRenderingContext2D,
  scene: SceneData,
  region: Rect,
  toCanvas: (rect: Rect) => Rect,
): void {
  const aiRegions = findDocumentRegions(scene).filter(
    ({ author, bounds }) => author === 'ai' && rectsIntersect(bounds, region),
  );
  context.save();
  context.fillStyle = AI_FILL;
  context.strokeStyle = AI_COLOR;
  context.lineWidth = 2;
  context.setLineDash([6, 4]);
  for (const { bounds } of aiRegions) {
    const padded = toCanvas({
      x: bounds.x - 4,
      y: bounds.y - 4,
      width: bounds.width + 8,
      height: bounds.height + 8,
    });
    context.fillRect(padded.x, padded.y, padded.width, padded.height);
    context.strokeRect(padded.x, padded.y, padded.width, padded.height);
  }
  // Ensure AI annotations whose notes extend beyond target bounds are framed too.
  for (const element of sceneElements(scene)) {
    if (element.author !== 'ai' || element.type !== 'annotation') continue;
    const full = rectUnion(occupiedAreas(element));
    if (!full || !rectsIntersect(full, region)) continue;
    const box = toCanvas(full);
    context.strokeRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4);
  }
  context.restore();
}

function drawLegend(context: CanvasRenderingContext2D, width: number): void {
  context.save();
  context.fillStyle = LEGEND_BG;
  context.fillRect(0, 0, width, LEGEND_HEIGHT);
  context.strokeStyle = LEGEND_BORDER;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, LEGEND_HEIGHT - 0.5);
  context.lineTo(width, LEGEND_HEIGHT - 0.5);
  context.stroke();
  context.fillStyle = AI_COLOR;
  context.font = '600 13px system-ui, sans-serif';
  context.textBaseline = 'middle';
  context.fillText(LEGEND_TEXT, 12, LEGEND_HEIGHT / 2, Math.max(1, width - 24));
  context.restore();
}

async function decodeSnapshot(base64: string, mediaType: string): Promise<ImageBitmap> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return createImageBitmap(new Blob([bytes], { type: mediaType }));
}

function canRenderCanvas(): boolean {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return false;
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('2d') !== null;
  } catch {
    return false;
  }
}
