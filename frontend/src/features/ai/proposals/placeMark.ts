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
import { parseColorToken } from '@/shared/lib/inkColor';
import type { RunContext } from '../context/buildRunContext';
import type { CanvasProposal } from '../protocol';
import { letterAt, type Surroundings } from './blockPlacement';
import { occupiedAreas } from './footprint';
import { scaleFor } from './handwritingNear';
import { targetOf } from './originals';
import { strokesOf } from './pagePlace';
import type { PendingProposal } from './PendingProposal';
import { resolveAnchor } from './resolveAnchor';

const NOTE_GAP = 12;

const ARROW_GAP = 40;
const AI_INK = 'ink.ai';

export function placeMark(
  { id, target, style, note, color }: Extract<CanvasProposal, { kind: 'annotate' }>,
  context: RunContext,
  surroundings: Surroundings,
): PendingProposal | null {
  const { scene, pending, corner } = surroundings;
  const place = resolveAnchor(target, context, scene);
  if (!place) return null;

  const isOnInk = strokesOf(scene, place.elementIds).length > 0;
  const strokes = isOnInk ? strokesOf(scene) : [];
  const resolvedColor = (color ? parseColorToken(color) : null) ?? AI_INK;
  const bare: AnnotationElement = {
    id: nanoid(),
    type: 'annotation',
    author: 'ai',
    createdAt: Date.now(),
    ...place.rect,
    style,
    color: resolvedColor,
    scale: scaleFor(letterAt({ anchor: place.rect, strokes }, surroundings)),
  };
  return {
    id,
    kind: 'mark',
    element: note ? withNote(bare, note, occupiedAreas(scene, pending), corner) : bare,
    target: targetOf(pickElements(scene, place.elementIds)),
  };
}

function withNote(
  mark: AnnotationElement,
  note: string,
  obstacles: Rect[],
  corner?: Point,
): AnnotationElement {
  const isArrow = mark.style === 'arrow';
  const scale = mark.scale ?? 1;
  const position = findPlacement({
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
