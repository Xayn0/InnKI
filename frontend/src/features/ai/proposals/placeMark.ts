import { nanoid } from 'nanoid';
import {
  findPlacement,
  inflateRect,
  markBounds,
  noteSize,
  pickElements,
  rectRight,
  rectsIntersect,
  sceneElements,
  type AnnotationElement,
  type Point,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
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
  const placed = pushMarkPastContent(bare, scene);
  return {
    id,
    kind: 'mark',
    element: note ? withNote(placed, note, occupiedAreas(scene, pending), corner) : placed,
    target: targetOf(pickElements(scene, place.elementIds)),
  };
}

function pushMarkPastContent(mark: AnnotationElement, scene: SceneData): AnnotationElement {
  if (mark.style !== 'check' && mark.style !== 'cross') return mark;
  const scale = mark.scale ?? 1;
  const size = clamp((mark.height / scale) * 0.6, 16, 26) * scale;
  const candidates = sceneElements(scene).filter(
    (element) =>
      (element.type === 'stroke' && element.tool === 'pen') ||
      element.type === 'text' ||
      element.type === 'block',
  );
  let width = mark.width;
  for (let pass = 0; pass < 4; pass += 1) {
    const glyphBox: Rect = inflateRect(
      {
        x: mark.x + width + 10 * scale,
        y: mark.y + (mark.height - size) / 2,
        width: size,
        height: size,
      },
      4 * scale,
    );
    const hits = candidates.filter((element) => rectsIntersect(element, glyphBox));
    if (hits.length === 0) break;
    const nextWidth = Math.max(...hits.map((element) => rectRight(element))) - mark.x;
    if (nextWidth <= width) break;
    width = nextWidth;
  }
  return width === mark.width ? mark : { ...mark, width };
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
