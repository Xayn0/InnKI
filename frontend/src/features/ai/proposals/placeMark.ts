/** Puts the marks of the AI on what they are about, with their note next to them. */
import { nanoid } from 'nanoid';
import {
  findPlacement,
  markBounds,
  noteSize,
  pickElements,
  type AnnotationElement,
  type Point,
  type Rect,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import type { CanvasProposal } from '../protocol';
import type { Surroundings } from './blockPlacement';
import { occupiedAreas } from './footprint';
import { targetOf } from './originals';
import type { PendingProposal } from './PendingProposal';
import { resolveAnchor } from './resolveAnchor';

const NOTE_GAP = 12;
/** An arrow needs some distance between the note and its target to be visible. */
const ARROW_GAP = 40;
const AI_INK = 'ink.ai';

/** Null when nobody knows what the mark is about: in the wrong place it is worse than none. */
export function placeMark(
  { id, target, style, note }: Extract<CanvasProposal, { kind: 'annotate' }>,
  context: RunContext,
  { scene, pending, corner }: Surroundings,
): PendingProposal | null {
  const place = resolveAnchor(target, context, scene);
  if (!place) return null;

  const bare: AnnotationElement = {
    id: nanoid(),
    type: 'annotation',
    author: 'ai',
    createdAt: Date.now(),
    ...place.rect,
    style,
    color: AI_INK,
  };
  return {
    id,
    kind: 'mark',
    element: note ? withNote(bare, note, occupiedAreas(scene, pending), corner) : bare,
    target: targetOf(pickElements(scene, place.elementIds)),
  };
}

/**
 * The note goes right next to its mark, even if that is outside the visible area: farther away, it
 * would seem to be about other work. The view is moved to it afterwards.
 */
function withNote(
  mark: AnnotationElement,
  note: string,
  obstacles: Rect[],
  corner?: Point,
): AnnotationElement {
  const isArrow = mark.style === 'arrow';
  const position = findPlacement({
    // An arrow starts at the note, so until then there is only its target to stay clear of.
    anchor: isArrow ? mark : markBounds(mark),
    size: noteSize(note),
    obstacles,
    preferred: 'right',
    gap: isArrow ? ARROW_GAP : NOTE_GAP,
    corner,
  });
  return { ...mark, note, noteOffset: { x: position.x - mark.x, y: position.y - mark.y } };
}
