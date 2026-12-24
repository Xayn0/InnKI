/**
 * Prepares a scene for a picture of it. Blocks become text, so that they can be read and ink stays on top
 * of them. If the content of the AI is to be highlighted, everything else becomes gray. Pure.
 */
import { blockSource } from '@/features/blocks';
import type {
  Author,
  BlockElement,
  CanvasElement,
  InkColor,
  SceneData,
  TextElement,
} from '@/features/canvas';

export type PictureMode = 'normal' | 'ai';

export const AI_COLOR = '#a21caf';
const INK_COLORS: Record<Author, InkColor> = { ai: AI_COLOR, user: '#4b5563' };
const HIGHLIGHTER_COLORS: Record<Author, InkColor> = {
  ai: 'rgb(192 38 211 / 0.28)',
  user: 'rgb(107 114 128 / 0.22)',
};

const BLOCK_FONT_SIZE = 13;
/** Between the frame of a block and its text. */
const BLOCK_PADDING = { x: 8, y: 6 };

export function sceneForPicture(scene: SceneData, mode: PictureMode): SceneData {
  const elements = Object.values(scene.elements).map((element): [string, CanvasElement] => {
    const readable = element.type === 'block' ? blockAsText(element) : element;
    return [element.id, mode === 'ai' ? colorByAuthor(readable) : readable];
  });
  return { ...scene, elements: Object.fromEntries(elements) };
}

function blockAsText(block: BlockElement): TextElement {
  const { id, author, createdAt, x, y, width, height, data, scale = 1 } = block;
  const source = blockSource(data);
  return {
    id,
    author,
    createdAt,
    type: 'text',
    x: x + BLOCK_PADDING.x,
    y: y + BLOCK_PADDING.y,
    width: Math.max(1, width - 2 * BLOCK_PADDING.x),
    height: Math.max(1, height - 2 * BLOCK_PADDING.y),
    text: data.title ? `${data.title}\n${source}` : source,
    fontSize: BLOCK_FONT_SIZE * scale,
    color: 'ink.default',
  };
}

function colorByAuthor(element: CanvasElement): CanvasElement {
  if (!('color' in element)) return element;
  const isHighlighter = element.type === 'stroke' && element.tool === 'highlighter';
  const colors = isHighlighter ? HIGHLIGHTER_COLORS : INK_COLORS;
  return { ...element, color: colors[element.author] };
}
