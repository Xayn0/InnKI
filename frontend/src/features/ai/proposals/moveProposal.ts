import {
  canScaleElements,
  capitalHeight,
  moveElement,
  rectUnion,
  scaleElement,
  type BlockData,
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
import { enclosingInterior, hasWalledInterior } from './innerBox';
import type { ReplaceHint } from './materializeProposal';
import { findOriginal, targetOf, type Original } from './originals';
import { strokesOf } from './pagePlace';
import {
  changesAnyOf,
  type PendingProposal,
  type Result,
  type TargetElement,
} from './PendingProposal';
import { resolveContainer } from './resolveAnchor';

type MoveProposal = Extract<CanvasProposal, { kind: 'move' }>;

export interface MoveWorkplace {
  context: RunContext;
  lookAround: () => Surroundings;
  writers: Writers;
  replacing?: ReplaceHint;
}

export interface MovedResult {
  proposal: PendingProposal | null;
  takesBack: string[];
}

const SMALLEST_MOVE_SCALE = 0.2;
const MAX_MOVE_SCALE = 5;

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

export function letterOf({ elements, pending }: Original): number | undefined {
  const [shown] = pending;
  if (!shown || !('elements' in shown)) return currentLetterOf(elements);
  return currentLetterOf(shown.elements, 'letterHeight' in shown ? shown.letterHeight : undefined);
}

export async function materializeMove(
  { id, regionIds, anchor, placement, size, scale }: MoveProposal,
  { context, lookAround, writers, replacing }: MoveWorkplace,
): Promise<MovedResult | null> {
  const before = lookAround();
  const { elements, pending: earlier } = findOriginal(regionIds, context, before);
  const elementIds = elements.map((element) => element.id);
  const superseded = before.pending.filter(
    (other) => other.kind === 'move' && !earlier.includes(other) && changesAnyOf(other, elementIds),
  );
  const takesBack = [...earlier, ...superseded].map((other) => other.id);
  const isInPlace = anchor.regionId === undefined && anchor.rect === undefined;
  const moveOptions: MoveOptions = {
    anchor,
    placement,
    size,
    scale,
    isInPlace,
    context,
    before,
    lookAround,
    takesBack,
    elementIds,
    replacing,
    writers,
  };

  const [onlyPending] = earlier;
  if (earlier.length === 1 && onlyPending?.kind === 'add' && elements.length === 0) {
    const moved = await movePendingResult(onlyPending, { ...moveOptions, elementIds: [] });
    return moved ? { proposal: { id, kind: 'add', ...moved }, takesBack } : null;
  }

  if (
    earlier.length === 1 &&
    onlyPending?.kind === 'replace' &&
    elementIds.every((elementId) => onlyPending.target.some((target) => target.id === elementId))
  ) {
    const moved = await movePendingResult(onlyPending, moveOptions);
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
    return movePendingEdit(id, onlyPending, moveOptions);
  }

  const previousMove = earlier.length === 1 && onlyPending?.kind === 'move' ? onlyPending : null;
  const currentElements = previousMove ? previousMove.elements : elements;
  const target: TargetElement[] = previousMove ? previousMove.target : targetOf(elements);
  if (currentElements.length === 0) return null;

  return moveAcceptedElements(id, currentElements, target, moveOptions);
}

interface MoveOptions {
  anchor: Anchor;
  placement: Placement;
  size?: SizeHint;
  scale?: number;
  isInPlace: boolean;
  context: RunContext;
  before: Surroundings;
  lookAround: () => Surroundings;
  takesBack: string[];
  elementIds: ElementId[];
  replacing?: ReplaceHint;
  writers: Writers;
}

interface TargetRoom {
  fitInside?: Rect;
  destinationArea?: Rect;
  surroundingLetter: number | null;
  allExceptIds: ElementId[];
}

function resolveTargetRoom(
  currentArea: Rect,
  { anchor, placement, size, isInPlace, context, before, elementIds, replacing }: MoveOptions,
): TargetRoom {
  const allExceptIds = [...elementIds, ...(replacing?.exceptIds ?? [])];
  let frameInside: Rect | undefined;
  let destinationArea: Rect | undefined;
  if (placement === 'inside' && !isInPlace) {
    const container = resolveContainer(anchor, context, before.scene);
    const isWalled =
      container !== null &&
      (container.isFrame ||
        (!container.isExplicitBox &&
          hasWalledInterior(container.rect, before.scene, allExceptIds)));
    if (isWalled) {
      frameInside = insideArea(anchor, context, before.scene, allExceptIds) ?? undefined;
    } else {
      destinationArea = replacing?.area ?? container?.rect;
    }
  } else {
    destinationArea = replacing?.area ?? undefined;
    if (isInPlace) {
      frameInside = enclosingInterior(currentArea, allExceptIds, before.scene) ?? undefined;
    }
  }
  const fillFree =
    !frameInside && size === 'fill'
      ? freeRoomFor(anchor, context, before, allExceptIds)
      : undefined;
  const surroundingLetter = frameInside
    ? surroundingWritingHeight(frameInside, before.scene, before.zoom)
    : null;
  return { fitInside: frameInside ?? fillFree, destinationArea, surroundingLetter, allExceptIds };
}

function placeMoved(
  size: { width: number; height: number },
  currentArea: Rect,
  targetRoom: TargetRoom,
  options: MoveOptions,
): Point {
  const { fitInside, destinationArea, allExceptIds } = targetRoom;
  const surroundings = without(options.lookAround(), options.takesBack);
  if (fitInside) return placeInside(size, fitInside, surroundings.pending, surroundings.scene);
  if (destinationArea) {
    return findRoomInPlaceOf(destinationArea, allExceptIds, size, surroundings);
  }
  if (options.isInPlace) {
    return findRoomInPlaceOf(currentArea, allExceptIds, size, surroundings);
  }
  return findPosition(
    size,
    options.anchor,
    options.placement,
    options.context,
    surroundings,
    allExceptIds,
  );
}

function outsideOptions(options: MoveOptions): MoveOptions {
  return options.placement === 'inside' ? { ...options, placement: 'below' } : options;
}

function recomposeElements(
  data: BlockData,
  style: AnswerStyle,
  currentArea: Rect,
  currentLetter: number | undefined,
  { fitInside, surroundingLetter }: TargetRoom,
  options: MoveOptions,
) {
  return composeResult(
    data,
    {
      style,
      size: options.size,
      scaleFactor: options.scale,
      currentLetter,
      hasExplicitColors: data.kind === 'markdown' && /\\textcolor\b/i.test(data.markdown),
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
}

async function movePendingResult(pending: Result, options: MoveOptions): Promise<Result | null> {
  const currentArea = rectUnion(pending.elements);
  if (!currentArea) return null;
  const targetRoom = resolveTargetRoom(currentArea, options);
  const { fitInside, surroundingLetter } = targetRoom;
  const isDrawing =
    pending.isDrawing || (pending.data.kind === 'markdown' && !pending.data.markdown.trim());

  if (
    isDrawing &&
    (fitInside !== undefined || options.size !== undefined || options.scale !== undefined)
  ) {
    const scale = computeMoveScale(
      pending.elements,
      currentArea,
      fitInside,
      surroundingLetter,
      options.size,
      options.scale,
    );
    const movedSize = { width: currentArea.width * scale, height: currentArea.height * scale };
    const fitsTarget =
      !fitInside ||
      (movedSize.width <= fitInside.width + 0.5 && movedSize.height <= fitInside.height + 0.5);
    const placementRoom = fitsTarget ? targetRoom : { ...targetRoom, fitInside: undefined };
    const position = placeMoved(
      movedSize,
      currentArea,
      placementRoom,
      fitsTarget ? options : outsideOptions(options),
    );
    const elements =
      Math.abs(scale - 1) < 1e-3
        ? pending.elements.map((element) =>
            moveElement(element, { x: position.x - currentArea.x, y: position.y - currentArea.y }),
          )
        : pending.elements.map((element) => {
            const scaled = scaleElement(element, currentArea, position, scale);
            return scaled.type === 'stroke' || scaled.type === 'block' ? scaled : element;
          });
    return {
      data: pending.data,
      isDrawing: true,
      letterHeight: pending.letterHeight !== undefined ? pending.letterHeight * scale : undefined,
      elements,
    };
  }

  const shouldRecompose =
    !isDrawing &&
    (fitInside !== undefined || options.size !== undefined || options.scale !== undefined);

  if (shouldRecompose) {
    const style: AnswerStyle = pending.elements.some((el) => el.type === 'stroke')
      ? 'handwriting'
      : 'typed';
    const currentLetter = currentLetterOf(pending.elements, pending.letterHeight);
    const result = await recomposeElements(
      pending.data,
      style,
      currentArea,
      currentLetter,
      targetRoom,
      options,
    );
    const fitsTarget = !fitInside || result.fitsInside !== false;
    const placementRoom = fitsTarget ? targetRoom : { ...targetRoom, fitInside: undefined };
    const position = placeMoved(
      result.size,
      currentArea,
      placementRoom,
      fitsTarget ? options : outsideOptions(options),
    );
    return result.placeAt(position);
  }

  const position = placeMoved(
    { width: currentArea.width, height: currentArea.height },
    currentArea,
    targetRoom,
    options,
  );
  const offset = { x: position.x - currentArea.x, y: position.y - currentArea.y };
  return {
    data: pending.data,
    letterHeight: pending.letterHeight,
    ...(pending.isDrawing ? { isDrawing: true } : {}),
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
  const targetRoom = resolveTargetRoom(currentArea, options);
  const { fitInside } = targetRoom;
  let nextData = edit.data;
  let nextSize = edit.size;
  let nextScale = edit.scale;
  let fitsTarget = true;

  if (fitInside !== undefined || options.size !== undefined || options.scale !== undefined) {
    const composed = await recomposeElements(
      edit.data,
      'typed',
      currentArea,
      USUAL_LETTER * edit.scale,
      targetRoom,
      options,
    );
    fitsTarget = composed.fitsInside !== false;
    const placed = composed.placeAt({ x: 0, y: 0 }).elements[0];
    nextSize = composed.size;
    if (placed?.type === 'block') {
      nextData = placed.data;
      nextScale = placed.scale ?? 1;
    }
  }

  const placementRoom =
    fitInside && !fitsTarget ? { ...targetRoom, fitInside: undefined } : targetRoom;
  const position = placeMoved(
    nextSize,
    currentArea,
    placementRoom,
    fitInside && !fitsTarget ? outsideOptions(options) : options,
  );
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
  const targetRoom = resolveTargetRoom(currentArea, options);
  const { fitInside, surroundingLetter } = targetRoom;

  const [single] = currentElements;
  if (
    currentElements.length === 1 &&
    single?.type === 'block' &&
    (fitInside !== undefined || options.size !== undefined || options.scale !== undefined)
  ) {
    const composed = await recomposeElements(
      single.data,
      'typed',
      currentArea,
      USUAL_LETTER * (single.scale ?? 1),
      targetRoom,
      options,
    );
    const fitsTarget = !fitInside || composed.fitsInside !== false;
    const placementRoom = fitsTarget ? targetRoom : { ...targetRoom, fitInside: undefined };
    const position = placeMoved(
      composed.size,
      currentArea,
      placementRoom,
      fitsTarget ? options : outsideOptions(options),
    );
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
    options.scale,
  );
  const movedSize = { width: currentArea.width * scale, height: currentArea.height * scale };
  const position = placeMoved(movedSize, currentArea, targetRoom, options);
  const movedElements =
    Math.abs(scale - 1) < 1e-3
      ? currentElements.map((element) =>
          moveElement(element, { x: position.x - currentArea.x, y: position.y - currentArea.y }),
        )
      : currentElements.map((element) => scaleElement(element, currentArea, position, scale));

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
  scaleFactor?: number,
): number {
  if (!canScaleElements(elements)) return 1;

  if (scaleFactor !== undefined) {
    const wanted = Math.min(MAX_MOVE_SCALE, Math.max(SMALLEST_MOVE_SCALE, scaleFactor));
    if (!fitInside) return wanted;
    const fitScale = Math.min(
      fitInside.width / Math.max(area.width, 1),
      fitInside.height / Math.max(area.height, 1),
    );
    return Math.max(SMALLEST_MOVE_SCALE, Math.min(wanted, fitScale));
  }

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

function without(surroundings: Surroundings, proposalIds: readonly string[]): Surroundings {
  const pending = surroundings.pending.filter(({ id }) => !proposalIds.includes(id));
  return { ...surroundings, pending };
}
