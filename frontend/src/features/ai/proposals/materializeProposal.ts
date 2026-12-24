/**
 * Turns a proposal from the server into something the canvas can show. The AI decides what to
 * write and which side it would like; the position is worked out here, so that a result lands next
 * to the work it belongs to and never on top of anything.
 *
 * What the AI proposes about its own pending results replaces them or takes them back at once: they
 * are not the user's yet, and the canvas should never show two versions of the same answer.
 */
import { BLOCK_WIDTHS } from '@/features/blocks';
import {
  moveElement,
  rectUnion,
  type BlockData,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { RunContext } from '../context/buildRunContext';
import { readLines } from '../page/textLines';
import type {
  Anchor,
  AnswerStyle,
  CanvasProposal,
  Placement,
  SizeHint,
  WidthHint,
} from '../protocol';
import {
  findPosition,
  findRoomInPlaceOf,
  freeRoomFor,
  insideArea,
  placeInside,
  letterAt,
  widthInSection,
  type Surroundings,
} from './blockPlacement';
import {
  composeResult,
  newBlock,
  roomFor,
  sizeTyped,
  WRITERS,
  type Writers,
} from './composeResult';
import { scaleFor, surroundingWritingHeight } from './handwritingNear';
import { enclosingInterior } from './innerBox';
import { findOriginal, pendingAmong, removableElements, targetOf } from './originals';
import { findPagePlace, strokesOf } from './pagePlace';
import { changesAnyOf, type PendingProposal, type Result } from './PendingProposal';
import { placeMark } from './placeMark';

/** The user keeps writing during a run, so this is read right before something is placed. */
type LookAround = () => Surroundings;

type ProposalOf<Kind extends CanvasProposal['kind']> = Extract<CanvasProposal, { kind: Kind }>;

export interface Materialized {
  /** Null when the AI only takes something back. */
  proposal: PendingProposal | null;
  /** The pending proposals that go away. */
  takesBack: string[];
}

/** What a step of this module works with. */
interface Workplace {
  context: RunContext;
  lookAround: LookAround;
  writers: Writers;
}

/** Resolves to null when there is nothing to propose, e.g. everything to erase is gone. */
export async function materializeProposal(
  proposal: CanvasProposal,
  context: RunContext,
  lookAround: LookAround,
  writers: Writers = WRITERS,
): Promise<Materialized | null> {
  const workplace: Workplace = { context, lookAround, writers };
  const { id } = proposal;
  switch (proposal.kind) {
    case 'write': {
      const { markdown, title } = proposal;
      return addNew(proposal, { kind: 'markdown', markdown, title }, workplace);
    }
    case 'graph': {
      const { graph, title } = proposal;
      return addNew(proposal, { kind: 'graph', graph, title }, workplace);
    }
    case 'plot': {
      const { plot, title } = proposal;
      // How accurate a plot has to be is up to the user, so there is no choice for the model.
      const style = context.answerStyle;
      return addNew({ ...proposal, style }, { kind: 'plot', plot, title }, workplace);
    }
    case 'annotate':
      return only(placeMark(proposal, context, lookAround()));
    case 'edit':
      return edit(proposal, workplace);
    case 'replace': {
      const { regionIds, style, markdown, title } = proposal;
      return replace(id, regionIds, style, { kind: 'markdown', markdown, title }, workplace);
    }
    case 'move':
      return move(proposal, workplace);
    case 'erase':
      return erase(proposal, context, lookAround());
    case 'document': {
      const { style, title, sections } = proposal;
      return only({ id, kind: 'document', style, title, sections });
    }
    default:
      return assertNever(proposal);
  }
}

function only(proposal: PendingProposal | null): Materialized | null {
  return proposal && { proposal, takesBack: [] };
}

/* ----------------------------------------- New content ---------------------------------------- */

interface NewContent {
  id: string;
  style: AnswerStyle;
  anchor: Anchor;
  placement: Placement;
  width?: WidthHint;
  size?: SizeHint;
}

async function addNew(
  { id, style, anchor, placement, width, size }: NewContent,
  data: BlockData,
  { context, lookAround, writers }: Workplace,
): Promise<Materialized> {
  const before = lookAround();
  const frameInside =
    placement === 'inside' ? (insideArea(anchor, context, before.scene) ?? undefined) : undefined;
  const fillFree =
    !frameInside && size === 'fill' ? freeRoomFor(anchor, context, before) : undefined;
  const fitInside = frameInside ?? fillFree;
  const surroundingLetter = frameInside
    ? surroundingWritingHeight(frameInside, before.scene, before.zoom)
    : null;
  const place = fitInside
    ? { anchor: fitInside, strokes: strokesOf(before.scene), lines: null }
    : findPagePlace(anchor, context, before.scene);
  const maxWidth = fitInside ? undefined : widthInSection(anchor, placement, context, before);
  const result = await composeResult(
    data,
    { style, width, size, place, maxWidth, fitInside, surroundingLetter, surroundings: before },
    writers,
  );

  const surroundings = lookAround();
  const takesBack = earlierVersions(data.title, context, surroundings.pending);
  const position = fillFree
    ? placeInside(
        result.size,
        fillFree,
        without(surroundings, takesBack).pending,
        surroundings.scene,
      )
    : findPosition(result.size, anchor, placement, context, without(surroundings, takesBack));
  return { proposal: { id, kind: 'add', ...result.placeAt(position) }, takesBack };
}

/**
 * Pending results of earlier answers under the same title. A small model that is asked to do it
 * differently often forgets to take the first version back.
 */
function earlierVersions(
  title: string | undefined,
  context: RunContext,
  pending: readonly PendingProposal[],
): string[] {
  if (!title) return [];
  const earlier = new Set([...context.regions.values()].map(({ proposalId }) => proposalId));
  return pending
    .filter((other) => other.kind === 'add' && other.data.title === title && earlier.has(other.id))
    .map((other) => other.id);
}

function without(surroundings: Surroundings, proposalIds: readonly string[]): Surroundings {
  const pending = surroundings.pending.filter(({ id }) => !proposalIds.includes(id));
  return { ...surroundings, pending };
}

/* ---------------------------------------- New versions ---------------------------------------- */

async function edit(
  { id, blockId, markdown, title }: ProposalOf<'edit'>,
  workplace: Workplace,
): Promise<Materialized> {
  const { context, lookAround, writers } = workplace;
  const { scene, pending } = lookAround();
  const [earlier] = pendingAmong([blockId], context, pending);
  if (earlier && 'data' in earlier && earlier.kind !== 'edit') {
    const data: BlockData = { kind: 'markdown', markdown, title: title ?? earlier.data.title };
    return replace(id, [blockId], 'typed', data, workplace);
  }
  const block = scene.elements[blockId];
  if (block?.type !== 'block') {
    // The block was deleted during the run. The new version is still an answer to the user.
    const anchor = { regionId: blockId };
    const content: NewContent = { id, style: 'typed', anchor, placement: 'auto' };
    return addNew(content, { kind: 'markdown', markdown, title }, workplace);
  }

  const data: BlockData = { kind: 'markdown', markdown, title: title ?? block.data.title };
  const hint = block.width / (block.scale ?? 1) > BLOCK_WIDTHS.medium ? 'wide' : 'medium';
  const before = lookAround();
  const letter = letterAt({ anchor: block, strokes: strokesOf(scene) }, before);
  const room = roomFor(before);
  const { size, scale } = await sizeTyped(data, hint, scaleFor(letter), room, writers);
  // The user may have moved or deleted the block while its new version was measured.
  const surroundings = lookAround();
  const current = surroundings.scene.elements[blockId];
  const position = current ? findRoomInPlaceOf(current, [blockId], size, surroundings) : block;
  const { x, y } = current ?? block;
  return {
    proposal: {
      id,
      kind: 'edit',
      blockId,
      data,
      size,
      scale,
      offset: { x: position.x - x, y: position.y - y },
      replacement: newBlock(data, size, scale, position),
    },
    takesBack: [],
  };
}

async function replace(
  id: string,
  regionIds: readonly string[],
  style: AnswerStyle,
  data: BlockData,
  workplace: Workplace,
): Promise<Materialized> {
  const { context, lookAround, writers } = workplace;
  const before = lookAround();
  const beforeOriginal = findOriginal(regionIds, context, before);
  const area = beforeOriginal.area;
  if (!area) {
    // The user erased the original during the run. The clean version is still what they asked for.
    const anchor = { regionId: regionIds[0] };
    return addNew({ id, style, anchor, placement: 'auto' }, data, workplace);
  }
  const beforeEnclosing = enclosingInterior(
    area,
    beforeOriginal.elements.map((element) => element.id),
    before.scene,
  );
  const options = {
    style,
    place: {
      anchor: area,
      strokes: strokesOf(before.scene),
      lines: readLines(beforeOriginal.elements.filter((element) => element.type === 'stroke')),
    },
    originalWidth: area.width,
    fitInside: beforeEnclosing ?? undefined,
  };
  const result = await composeResult(data, { ...options, surroundings: before }, writers);

  const surroundings = lookAround();
  const { elements, pending, area: currentArea } = findOriginal(regionIds, context, surroundings);
  const takesBack = pending.map((earlier) => earlier.id);
  const elementIds = elements.map((element) => element.id);
  const enclosing = enclosingInterior(currentArea ?? area, elementIds, surroundings.scene);
  const position = enclosing
    ? placeInside(
        result.size,
        enclosing,
        without(surroundings, takesBack).pending.filter(
          (proposal) => !changesAnyOf(proposal, elementIds),
        ),
        surroundings.scene,
      )
    : findRoomInPlaceOf(
        currentArea ?? area,
        elementIds,
        result.size,
        without(surroundings, takesBack),
      );
  const content = result.placeAt(position);
  const target = targetOf(elements);
  return {
    proposal:
      target.length > 0
        ? { id, kind: 'replace', ...content, target, showsOriginal: false }
        : { id, kind: 'add', ...content },
    takesBack,
  };
}

/* ------------------------------------------- Moving ------------------------------------------- */

const SMALLEST_MOVE_SCALE = 0.2;
const MIN_MOVED_STROKE_SIZE = 1.2;

async function move(
  { id, regionIds, anchor, placement }: ProposalOf<'move'>,
  { context, lookAround, writers }: Workplace,
): Promise<Materialized | null> {
  const before = lookAround();
  const { elements, pending: earlier } = findOriginal(regionIds, context, before);
  const elementIds = elements.map((element) => element.id);
  const superseded = before.pending.filter(
    (other) => other.kind === 'move' && !earlier.includes(other) && changesAnyOf(other, elementIds),
  );
  const takesBack = [...earlier, ...superseded].map((other) => other.id);
  const fitInside =
    placement === 'inside' ? (insideArea(anchor, context, before.scene) ?? undefined) : undefined;

  const [onlyPending] = earlier;
  if (earlier.length === 1 && onlyPending?.kind === 'add' && elements.length === 0) {
    const moved = await movePendingResult(onlyPending, {
      anchor,
      placement,
      fitInside,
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
      fitInside,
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
    const position = findPosition(
      onlyPending.size,
      anchor,
      placement,
      context,
      without(before, takesBack),
      elementIds,
    );
    const original = before.scene.elements[onlyPending.blockId];
    const offset = original
      ? { x: position.x - original.x, y: position.y - original.y }
      : onlyPending.offset;
    const replacement = { ...onlyPending.replacement, x: position.x, y: position.y };
    return {
      proposal: { ...onlyPending, id, offset, replacement },
      takesBack,
    };
  }

  if (elements.length === 0) return null;
  const area = rectUnion(elements);
  if (!area) return null;
  const isAllStrokes = elements.every(
    (element): element is StrokeElement => element.type === 'stroke',
  );
  let movedElements: CanvasElement[];
  if (fitInside && isAllStrokes && exceeds(area, fitInside)) {
    const scale = Math.max(
      SMALLEST_MOVE_SCALE,
      Math.min(fitInside.width / area.width, fitInside.height / area.height),
    );
    const movedSize = { width: area.width * scale, height: area.height * scale };
    const position = findPosition(
      movedSize,
      anchor,
      placement,
      context,
      without(before, takesBack),
      elementIds,
    );
    movedElements = elements.map((stroke) => scaleStrokeInto(stroke, area, position, scale));
  } else {
    const position = findPosition(
      { width: area.width, height: area.height },
      anchor,
      placement,
      context,
      without(before, takesBack),
      elementIds,
    );
    const offset = { x: position.x - area.x, y: position.y - area.y };
    movedElements = elements.map((element) => moveElement(element, offset));
  }

  return {
    proposal: { id, kind: 'move', elements: movedElements, target: targetOf(elements) },
    takesBack,
  };
}

async function movePendingResult(
  pending: Result,
  options: {
    anchor: ProposalOf<'move'>['anchor'];
    placement: Placement;
    fitInside: Rect | undefined;
    context: RunContext;
    before: Surroundings;
    lookAround: () => Surroundings;
    takesBack: string[];
    elementIds: ElementId[];
    writers: Writers;
  },
): Promise<Result | null> {
  const {
    anchor,
    placement,
    fitInside,
    context,
    before,
    lookAround,
    takesBack,
    elementIds,
    writers,
  } = options;
  const currentArea = rectUnion(pending.elements);
  if (!currentArea) return null;
  if (fitInside && exceeds(currentArea, fitInside)) {
    const style: AnswerStyle = pending.elements.some((el) => el.type === 'stroke')
      ? 'handwriting'
      : 'typed';
    const result = await composeResult(
      pending.data,
      {
        style,
        place: { anchor: fitInside, strokes: strokesOf(before.scene), lines: null },
        fitInside,
        surroundings: before,
      },
      writers,
    );
    const position = findPosition(
      result.size,
      anchor,
      placement,
      context,
      without(lookAround(), takesBack),
      elementIds,
    );
    return result.placeAt(position);
  }
  const position = findPosition(
    { width: currentArea.width, height: currentArea.height },
    anchor,
    placement,
    context,
    without(before, takesBack),
    elementIds,
  );
  const offset = { x: position.x - currentArea.x, y: position.y - currentArea.y };
  return {
    data: pending.data,
    elements: pending.elements.map((element) => moveElement(element, offset)),
  };
}

function exceeds(area: Rect, box: Rect): boolean {
  return area.width > box.width || area.height > box.height;
}

/** Scales a stroke uniformly around `origin` to `destination`, keeping pressure values untouched. */
function scaleStrokeInto(
  stroke: StrokeElement,
  origin: Rect,
  destination: { x: number; y: number },
  scale: number,
): StrokeElement {
  return {
    ...stroke,
    x: destination.x + (stroke.x - origin.x) * scale,
    y: destination.y + (stroke.y - origin.y) * scale,
    width: stroke.width * scale,
    height: stroke.height * scale,
    size: Math.max(MIN_MOVED_STROKE_SIZE, stroke.size * scale),
    // Points are flat [x0, y0, p0, x1, y1, p1, ...]; never scale pressure (index % 3 === 2).
    points: stroke.points.map((value, index) => (index % 3 === 2 ? value : value * scale)),
  };
}

/* ------------------------------------------- Removing ----------------------------------------- */

function erase(
  { id, regionIds }: ProposalOf<'erase'>,
  context: RunContext,
  { scene, pending }: Surroundings,
): Materialized | null {
  const earlier = pendingAmong(regionIds, context, pending);
  const elementIds = removableElements(regionIds, context, scene, earlier).map(
    (element) => element.id,
  );
  if (earlier.length === 0 && elementIds.length === 0) return null;
  return {
    proposal: elementIds.length > 0 ? { id, kind: 'erase', elementIds } : null,
    takesBack: earlier.map((proposal) => proposal.id),
  };
}
