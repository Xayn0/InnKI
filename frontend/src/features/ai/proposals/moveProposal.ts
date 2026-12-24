/**
 * Materializes `move` proposals: moving or resizing pending results and accepted canvas elements,
 * including refitting inside drawn frames and scaling in place ("fill", "larger", "smaller").
 */
import {
  capitalHeight,
  moveElement,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type Point,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import type { Anchor, AnswerStyle, CanvasProposal, Placement, SizeHint } from '../protocol';
import {
  findPosition,
  findRoomInPlaceOf,
  freeRoomFor,
  insideArea,
  placeInside,
  type Surroundings,
} from './blockPlacement';
import { composeResult, type Writers } from './composeResult';
import { MAX_DEFAULT_FILL_RATIO, SIZE_STEP } from './fitResult';
import { surroundingWritingHeight, USUAL_LETTER } from './handwritingNear';
import { enclosingInterior } from './innerBox';
import { findOriginal, targetOf, type Original } from './originals';
import { strokesOf } from './pagePlace';
import {
  changesAnyOf,
  type PendingProposal,
  type Result,
  type TargetElement,
} from './PendingProposal';

type MoveProposal = Extract<CanvasProposal, { kind: 'move' }>;

export interface MoveWorkplace {
  context: RunContext;
  lookAround: () => Surroundings;
  writers: Writers;
}

export interface MovedResult {
  proposal: PendingProposal | null;
  takesBack: string[];
}

const SMALLEST_MOVE_SCALE = 0.2;
const MIN_MOVED_STROKE_SIZE = 1.2;
const MIN_TEXT_FONT_SIZE = 8;

/** Estimates the current capital height of a pending or accepted result for relative scaling. */
export function currentLetterOf(
  elements: readonly CanvasElement[],
  storedLetter?: number,
): number | undefined {
  if (storedLetter !== undefined) return storedLetter;
  const block = elements.find((el) => el.type === 'block');
  if (block) return USUAL_LETTER * (block.scale ?? 1);
  const text = elements.find((el) => el.type === 'text');
  if (text) return text.fontSize * 1.1;
  const strokes = elements.filter((el): el is StrokeElement => el.type === 'stroke');
  return strokes.length > 0 ? (capitalHeight(strokes) ?? undefined) : undefined;
}

/** The same for an original. While a pending result takes its place, that is what the user sees. */
export function letterOf({ elements, pending }: Original): number | undefined {
  const [shown] = pending;
  if (!shown || !('elements' in shown)) return currentLetterOf(elements);
  return currentLetterOf(shown.elements, 'letterHeight' in shown ? shown.letterHeight : undefined);
}

export async function materializeMove(
  { id, regionIds, anchor, placement, size }: MoveProposal,
  { context, lookAround, writers }: MoveWorkplace,
): Promise<MovedResult | null> {
  const before = lookAround();
  const { elements, pending: earlier } = findOriginal(regionIds, context, before);
  const elementIds = elements.map((element) => element.id);
  const superseded = before.pending.filter(
    (other) => other.kind === 'move' && !earlier.includes(other) && changesAnyOf(other, elementIds),
  );
  const takesBack = [...earlier, ...superseded].map((other) => other.id);
  const isInPlace = anchor.regionId === undefined && anchor.rect === undefined;

  const [onlyPending] = earlier;
  if (earlier.length === 1 && onlyPending?.kind === 'add' && elements.length === 0) {
    const moved = await movePendingResult(onlyPending, {
      anchor,
      placement,
      size,
      isInPlace,
      context,
      before,
      lookAround,
      takesBack,
      elementIds: [],
      writers,
    });
    return moved ? { proposal: { id, kind: 'add', ...moved }, takesBack } : null;
  }

  if (
    earlier.length === 1 &&
    onlyPending?.kind === 'replace' &&
    elementIds.every((elementId) => onlyPending.target.some((target) => target.id === elementId))
  ) {
    const moved = await movePendingResult(onlyPending, {
      anchor,
      placement,
      size,
      isInPlace,
      context,
      before,
      lookAround,
      takesBack,
      elementIds,
      writers,
    });
    return moved
      ? {
          proposal: {
            id,
            kind: 'replace',
            ...moved,
            target: onlyPending.target,
            showsOriginal: false,
          },
          takesBack,
        }
      : null;
  }

  if (earlier.length === 1 && onlyPending?.kind === 'edit') {
    return movePendingEdit(id, onlyPending, {
      anchor,
      placement,
      size,
      isInPlace,
      context,
      before,
      lookAround,
      takesBack,
      elementIds,
      writers,
    });
  }

  // If re-moving or re-resizing an earlier pending move, scale from its current ghost state so
  // repeated "larger" / "smaller" requests compound relative to what the user sees now.
  const previousMove = earlier.length === 1 && onlyPending?.kind === 'move' ? onlyPending : null;
  const currentElements = previousMove ? previousMove.elements : elements;
  const target: TargetElement[] = previousMove ? previousMove.target : targetOf(elements);
  if (currentElements.length === 0) return null;

  return moveAcceptedElements(id, currentElements, target, {
    anchor,
    placement,
    size,
    isInPlace,
    context,
    before,
    lookAround,
    takesBack,
    elementIds,
    writers,
  });
}

interface MoveOptions {
  anchor: Anchor;
  placement: Placement;
  size?: SizeHint;
  isInPlace: boolean;
  context: RunContext;
  before: Surroundings;
  lookAround: () => Surroundings;
  takesBack: string[];
  elementIds: ElementId[];
  writers: Writers;
}

interface TargetRoom {
  fitInside?: Rect;
  surroundingLetter: number | null;
}

function resolveTargetRoom(
  currentArea: Rect,
  { anchor, placement, size, isInPlace, context, before, elementIds }: MoveOptions,
): TargetRoom {
  const frameInside =
    placement === 'inside' && !isInPlace
      ? (insideArea(anchor, context, before.scene, elementIds) ?? undefined)
      : isInPlace
        ? (enclosingInterior(currentArea, elementIds, before.scene) ?? undefined)
        : undefined;
  const fillFree =
    !frameInside && size === 'fill' ? freeRoomFor(anchor, context, before, elementIds) : undefined;
  const surroundingLetter = frameInside
    ? surroundingWritingHeight(frameInside, before.scene, before.zoom)
    : null;
  return { fitInside: frameInside ?? fillFree, surroundingLetter };
}

function placeMoved(
  size: { width: number; height: number },
  currentArea: Rect,
  fitInside: Rect | undefined,
  options: MoveOptions,
): Point {
  const surroundings = without(options.lookAround(), options.takesBack);
  if (fitInside) return placeInside(size, fitInside, surroundings.pending, surroundings.scene);
  if (options.isInPlace) {
    return findRoomInPlaceOf(currentArea, options.elementIds, size, surroundings);
  }
  return findPosition(
    size,
    options.anchor,
    options.placement,
    options.context,
    surroundings,
    options.elementIds,
  );
}

async function movePendingResult(pending: Result, options: MoveOptions): Promise<Result | null> {
  const currentArea = rectUnion(pending.elements);
  if (!currentArea) return null;
  const { fitInside, surroundingLetter } = resolveTargetRoom(currentArea, options);
  const shouldRecompose = fitInside !== undefined || options.size !== undefined;

  if (shouldRecompose) {
    const style: AnswerStyle = pending.elements.some((el) => el.type === 'stroke')
      ? 'handwriting'
      : 'typed';
    const currentLetter = currentLetterOf(pending.elements, pending.letterHeight);
    const result = await composeResult(
      pending.data,
      {
        style,
        size: options.size,
        currentLetter,
        place: {
          anchor: fitInside ?? currentArea,
          strokes: strokesOf(options.before.scene),
          lines: null,
        },
        fitInside,
        surroundingLetter,
        surroundings: options.before,
      },
      options.writers,
    );
    const position = placeMoved(result.size, currentArea, fitInside, options);
    return result.placeAt(position);
  }

  const position = placeMoved(
    { width: currentArea.width, height: currentArea.height },
    currentArea,
    undefined,
    options,
  );
  const offset = { x: position.x - currentArea.x, y: position.y - currentArea.y };
  return {
    data: pending.data,
    letterHeight: pending.letterHeight,
    elements: pending.elements.map((element) => moveElement(element, offset)),
  };
}

async function movePendingEdit(
  id: string,
  edit: Extract<PendingProposal, { kind: 'edit' }>,
  options: MoveOptions,
): Promise<MovedResult> {
  const currentArea: Rect = {
    x: edit.replacement.x,
    y: edit.replacement.y,
    width: edit.size.width,
    height: edit.size.height,
  };
  const { fitInside, surroundingLetter } = resolveTargetRoom(currentArea, options);
  let nextData = edit.data;
  let nextSize = edit.size;
  let nextScale = edit.scale;

  if (fitInside !== undefined || options.size !== undefined) {
    const composed = await composeResult(
      edit.data,
      {
        style: 'typed',
        size: options.size,
        currentLetter: USUAL_LETTER * edit.scale,
        place: {
          anchor: fitInside ?? currentArea,
          strokes: strokesOf(options.before.scene),
          lines: null,
        },
        fitInside,
        surroundingLetter,
        surroundings: options.before,
      },
      options.writers,
    );
    const placed = composed.placeAt({ x: 0, y: 0 }).elements[0];
    nextSize = composed.size;
    if (placed?.type === 'block') {
      nextData = placed.data;
      nextScale = placed.scale ?? 1;
    }
  }

  const position = placeMoved(nextSize, currentArea, fitInside, options);
  const original = options.lookAround().scene.elements[edit.blockId];
  const offset = original
    ? { x: position.x - original.x, y: position.y - original.y }
    : edit.offset;
  const replacement = {
    ...edit.replacement,
    data: nextData,
    x: position.x,
    y: position.y,
    width: nextSize.width,
    height: nextSize.height,
    scale: nextScale,
  };
  return {
    proposal: {
      ...edit,
      id,
      data: nextData,
      size: nextSize,
      scale: nextScale,
      offset,
      replacement,
    },
    takesBack: options.takesBack,
  };
}

async function moveAcceptedElements(
  id: string,
  currentElements: readonly CanvasElement[],
  target: TargetElement[],
  options: MoveOptions,
): Promise<MovedResult | null> {
  const currentArea = rectUnion(currentElements);
  if (!currentArea) return null;
  const { fitInside, surroundingLetter } = resolveTargetRoom(currentArea, options);

  // A single accepted typed block carries its source data, so it can rewrap and rescale cleanly.
  const [single] = currentElements;
  if (
    currentElements.length === 1 &&
    single?.type === 'block' &&
    (fitInside !== undefined || options.size !== undefined)
  ) {
    const composed = await composeResult(
      single.data,
      {
        style: 'typed',
        size: options.size,
        currentLetter: USUAL_LETTER * (single.scale ?? 1),
        place: {
          anchor: fitInside ?? currentArea,
          strokes: strokesOf(options.before.scene),
          lines: null,
        },
        fitInside,
        surroundingLetter,
        surroundings: options.before,
      },
      options.writers,
    );
    const position = placeMoved(composed.size, currentArea, fitInside, options);
    const placed = composed.placeAt(position).elements[0];
    const updated: CanvasElement =
      placed?.type === 'block'
        ? {
            ...single,
            data: placed.data,
            x: position.x,
            y: position.y,
            width: placed.width,
            height: placed.height,
            scale: placed.scale,
          }
        : moveElement(single, { x: position.x - single.x, y: position.y - single.y });
    return {
      proposal: { id, kind: 'move', elements: [updated], target },
      takesBack: options.takesBack,
    };
  }

  const scale = computeMoveScale(
    currentElements,
    currentArea,
    fitInside,
    surroundingLetter,
    options.size,
  );
  const movedSize = { width: currentArea.width * scale, height: currentArea.height * scale };
  const position = placeMoved(movedSize, currentArea, fitInside, options);
  const movedElements =
    Math.abs(scale - 1) < 1e-3
      ? currentElements.map((element) =>
          moveElement(element, { x: position.x - currentArea.x, y: position.y - currentArea.y }),
        )
      : currentElements.map((element) => scaleElementInto(element, currentArea, position, scale));

  return {
    proposal: { id, kind: 'move', elements: movedElements, target },
    takesBack: options.takesBack,
  };
}

function computeMoveScale(
  elements: readonly CanvasElement[],
  area: Rect,
  fitInside: Rect | undefined,
  surroundingLetter: number | null,
  size: SizeHint | undefined,
): number {
  const canScale = elements.every(
    (element) => element.type === 'stroke' || element.type === 'text' || element.type === 'block',
  );
  if (!canScale) return 1;

  if (fitInside) {
    const fitScale = Math.min(
      fitInside.width / Math.max(area.width, 1),
      fitInside.height / Math.max(area.height, 1),
    );
    if (size === 'fill') return Math.max(SMALLEST_MOVE_SCALE, fitScale);
    if (size === 'larger') return Math.max(SMALLEST_MOVE_SCALE, Math.min(SIZE_STEP, fitScale));
    if (size === 'smaller') {
      return Math.max(SMALLEST_MOVE_SCALE, Math.min(1 / SIZE_STEP, fitScale));
    }
    // Default move into a drawn frame fills it, capped relative to surrounding user writing.
    const currentLetter = currentLetterOf(elements);
    const cap =
      surroundingLetter !== null && currentLetter !== undefined
        ? Math.max(1, (surroundingLetter * MAX_DEFAULT_FILL_RATIO) / currentLetter)
        : Infinity;
    return Math.max(SMALLEST_MOVE_SCALE, Math.min(fitScale, cap));
  }

  if (size === 'larger') return SIZE_STEP;
  if (size === 'smaller') return Math.max(SMALLEST_MOVE_SCALE, 1 / SIZE_STEP);
  return 1;
}

/** Scales an element uniformly around `origin` to `destination`, keeping stroke pressures intact. */
function scaleElementInto(
  element: CanvasElement,
  origin: Rect,
  destination: Point,
  scale: number,
): CanvasElement {
  const x = destination.x + (element.x - origin.x) * scale;
  const y = destination.y + (element.y - origin.y) * scale;
  if (element.type === 'stroke') {
    return {
      ...element,
      x,
      y,
      width: element.width * scale,
      height: element.height * scale,
      size: Math.max(MIN_MOVED_STROKE_SIZE, element.size * scale),
      // Points are flat [x0, y0, p0, x1, y1, p1, ...]; never scale pressure (index % 3 === 2).
      points: element.points.map((value, index) => (index % 3 === 2 ? value : value * scale)),
    };
  }
  if (element.type === 'text') {
    return {
      ...element,
      x,
      y,
      width: element.width * scale,
      height: element.height * scale,
      fontSize: Math.max(MIN_TEXT_FONT_SIZE, Math.round(element.fontSize * scale)),
    };
  }
  if (element.type === 'block') {
    return {
      ...element,
      x,
      y,
      width: element.width * scale,
      height: element.height * scale,
      // Exact, because the width over the scale decides where its lines break.
      scale: (element.scale ?? 1) * scale,
    };
  }
  return { ...element, x, y };
}

function without(surroundings: Surroundings, proposalIds: readonly string[]): Surroundings {
  const pending = surroundings.pending.filter(({ id }) => !proposalIds.includes(id));
  return { ...surroundings, pending };
}
