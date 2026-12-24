/** What a picture in an archive shows on top of the document: frames, highlights and a legend. */
import {
  inflateRect,
  occupiedAreas,
  rectsIntersect,
  rectUnion,
  sceneElements,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import { findDocumentRegions } from './documentRegions';
import { AI_COLOR, type PictureMode } from './pictureScene';

const BLOCK_FRAME_COLOR = '#c9c5bb';
const AI_FILL = 'rgba(162, 28, 175, 0.10)';
/** Between the content of the AI and its frame, in units of the canvas. */
const AI_PADDING = 4;
/** Between a mark with its note and their frame, in pixels. */
const MARK_PADDING_PX = 2;

export const LEGEND_HEIGHT = 32;
const LEGEND_TEXT = 'AI-generated content: purple / dashed  ·  Your content: gray';
const LEGEND_BACKGROUND = '#faf5ff';
const LEGEND_BORDER = '#e9d5ff';

/** Which part of the canvas a picture shows, and where. */
export interface PictureView {
  area: Rect;
  /** Pixels per unit of the canvas. */
  scale: number;
  /** Pixels above the content. */
  top: number;
}

/** With highlights, the blocks of the AI have a frame already. */
export function paintBlockFrames(
  context: CanvasRenderingContext2D,
  scene: SceneData,
  view: PictureView,
  mode: PictureMode,
): void {
  const blocks = sceneElements(scene).filter(
    ({ type, author }) => type === 'block' && !(mode === 'ai' && author === 'ai'),
  );
  context.strokeStyle = BLOCK_FRAME_COLOR;
  context.lineWidth = 1;
  for (const { x, y, width, height } of toPixels(blocks, view)) {
    context.strokeRect(x, y, width, height);
  }
}

export function paintAiHighlights(
  context: CanvasRenderingContext2D,
  scene: SceneData,
  view: PictureView,
): void {
  const regions = findDocumentRegions(scene)
    .filter(({ author }) => author === 'ai')
    .map(({ bounds }) => bounds);
  // The region of a mark is what it marks. Its note is next to that.
  const marks = sceneElements(scene)
    .filter(({ type, author }) => type === 'annotation' && author === 'ai')
    .flatMap((mark) => rectUnion(occupiedAreas(mark)) ?? []);

  context.save();
  context.fillStyle = AI_FILL;
  context.strokeStyle = AI_COLOR;
  context.lineWidth = 2;
  context.setLineDash([6, 4]);
  for (const box of toPixels(regions, view)) {
    const { x, y, width, height } = inflateRect(box, AI_PADDING * view.scale);
    context.fillRect(x, y, width, height);
    context.strokeRect(x, y, width, height);
  }
  for (const box of toPixels(marks, view)) {
    const { x, y, width, height } = inflateRect(box, MARK_PADDING_PX);
    context.strokeRect(x, y, width, height);
  }
  context.restore();
}

/** A line above the content. */
export function paintLegend(context: CanvasRenderingContext2D, width: number): void {
  context.fillStyle = LEGEND_BACKGROUND;
  context.fillRect(0, 0, width, LEGEND_HEIGHT);
  context.fillStyle = LEGEND_BORDER;
  context.fillRect(0, LEGEND_HEIGHT - 1, width, 1);
  context.fillStyle = AI_COLOR;
  context.font = '600 13px system-ui, sans-serif';
  context.textBaseline = 'middle';
  context.fillText(LEGEND_TEXT, 12, LEGEND_HEIGHT / 2, Math.max(1, width - 24));
}

/** Where rectangles of the canvas are in the picture, without those that are not in it. */
function toPixels(rects: readonly Rect[], { area, scale, top }: PictureView): Rect[] {
  return rects
    .filter((rect) => rectsIntersect(rect, area))
    .map(({ x, y, width, height }) => ({
      x: (x - area.x) * scale,
      y: (y - area.y) * scale + top,
      width: width * scale,
      height: height * scale,
    }));
}
