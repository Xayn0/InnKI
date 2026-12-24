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
import { letterAt, type Surroundings } from './blockPlacement';
import { occupiedAreas } from './footprint';
import { scaleFor } from './handwritingNear';
import { targetOf } from './originals';
import { strokesOf } from './pagePlace';
import type { PendingProposal } from './PendingProposal';
import { resolveAnchor } from './resolveAnchor';

/** Both next to writing of the usual size. */
const NOTE_GAP = 12;
/** An arrow needs some distance between the note and its target to be visible. */
const ARROW_GAP = 40;
const AI_INK = 'ink.ai';

/** Null when nobody knows what the mark is about: in the wrong place it is worse than none. */
export function placeMark(
  { id, target, style, note }: Extract<CanvasProposal, { kind: 'annotate' }>,
  context: RunContext,
  surroundings: Surroundings,
): PendingProposal | null {
  const { scene, pending, corner } = surroundings;
  const place = resolveAnchor(target, context, scene);
  if (!place) return null;

  const isOnInk = strokesOf(scene, place.elementIds).length > 0;
  const strokes = isOnInk ? strokesOf(scene) : [];
  const bare: AnnotationElement = {
    id: nanoid(),
    type: 'annotation',
    author: 'ai',
    createdAt: Date.now(),
    ...place.rect,
    style,
    color: AI_INK,
    scale: scaleFor(letterAt({ anchor: place.rect, strokes }, surroundings)),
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
  const scale = mark.scale ?? 1;
  const position = findPlacement({
    // An arrow starts at the note, so until then there is only its target to stay clear of.
    anchor: isArrow ? mark : markBounds(mark),
    size: noteSize(note, scale),
    obstacles,
    preferred: 'right',
    gap: (isArrow ? ARROW_GAP : NOTE_GAP) * scale,
    scale,
    corner,
  });
  return { ...mark, note, noteOffset: { x: position.x - mark.x, y: position.y - mark.y } };
}
