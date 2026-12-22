/** The paper that elements take up, for keeping AI output from covering anything. */
import {
  inflateRect,
  rectUnion,
  type AnnotationElement,
  type AnnotationStyle,
  type CanvasElement,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { PendingProposal } from './PendingProposal';
import { toPreviewItem } from './resolveProposal';

/** How the canvas renders notes: 15 px text on 20 px lines, wrapped at 240. */
const NOTE = { characterWidth: 8, lineHeight: 20, maxWidth: 240 };
/** Ticks and crosses are drawn in this much space to the right of their target. */
const TICK_WIDTH = 38;

/** Everything on the canvas, plus the ghosts that are still waiting for a decision. */
export function occupiedAreas(scene: SceneData, pending: readonly PendingProposal[]): Rect[] {
  const ghosts = pending.flatMap((proposal) => toPreviewItem(proposal, scene)?.elements ?? []);
  return [...Object.values(scene.elements), ...ghosts].flatMap(footprint);
}

/** An element's own box, and for marks also the drawn mark and its note. */
function footprint(element: CanvasElement): Rect[] {
  if (element.type !== 'annotation') return [element];
  const mark = markedArea(element.style, element);
  const note = noteArea(element);
  return note ? [mark, note] : [mark];
}

/** The space a mark covers around its target. */
export function markedArea(style: AnnotationStyle, target: Rect): Rect {
  switch (style) {
    case 'circle':
      return inflateRect(target, 14 + Math.max(target.width, target.height) * 0.08);
    case 'check':
    case 'cross':
      return { ...target, width: target.width + TICK_WIDTH };
    case 'underline':
    case 'highlight':
    case 'arrow':
      return inflateRect(target, 6);
    default:
      return assertNever(style);
  }
}

export function noteSize(note: string): Size {
  const width = note.length * NOTE.characterWidth;
  // Wrapping at words wastes some of each line.
  const lines = width <= NOTE.maxWidth ? 1 : Math.ceil(width / (NOTE.maxWidth * 0.85));
  return { width: Math.min(width, NOTE.maxWidth), height: lines * NOTE.lineHeight };
}

function noteArea({ x, y, width, note, noteOffset }: AnnotationElement): Rect | null {
  if (!note) return null;
  const offset: Point = noteOffset ?? { x: width + 24, y: 0 };
  return { x: x + offset.x, y: y + offset.y, ...noteSize(note) };
}

/** Bounding box of everything a proposal shows, or of what it would remove. */
export function proposalArea(proposal: PendingProposal, scene: SceneData): Rect | null {
  const item = toPreviewItem(proposal, scene);
  if (!item) return null;
  const elements =
    item.elements.length > 0
      ? item.elements
      : item.replacesIds.flatMap((id) => scene.elements[id] ?? []);
  return rectUnion(elements.flatMap(footprint));
}
