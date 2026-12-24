/**
 * Turns a proposal from the server into something the canvas can show. The AI decides what to
 * write and which side it would like; the position is worked out here, so that a result lands next
 * to the work it belongs to and never on top of anything.
 *
 * What the AI proposes about its own pending results replaces them or takes them back at once: they
 * are not the user's yet, and the canvas should never show two versions of the same answer.
 */
import { BLOCK_WIDTHS } from '@/features/blocks';
import type { BlockData, ElementId, Rect } from '@/features/canvas';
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
import { currentLetterOf, materializeMove } from './moveProposal';
import { findOriginal, pendingAmong, removableElements, targetOf } from './originals';
import { findPagePlace, strokesOf } from './pagePlace';
import { changesAnyOf, type PendingProposal, type TargetElement } from './PendingProposal';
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

/** Optional replacement context when an earlier erase in the same run is coalesced into a write. */
export interface ReplaceHint {
  /** Accepted canvas elements to replace (empty when only replacing a taken-back pending result). */
  target: TargetElement[];
  /** Pending erase proposal id from this run to remove when coalescing. */
  eraseProposalId: string | null;
  /** Bounding area of the erased content, used as fallback location when no frame is targeted. */
  area: Rect | null;
  /** Capital height of the erased content, for relative "larger" / "smaller" sizing. */
  letterHeight?: number;
}

/** What a step of this module works with. */
interface Workplace {
  context: RunContext;
  lookAround: LookAround;
  writers: Writers;
  replacing?: ReplaceHint;
}

/** Resolves to null when there is nothing to propose, e.g. everything to erase is gone. */
export async function materializeProposal(
  proposal: CanvasProposal,
  context: RunContext,
  lookAround: LookAround,
  writers: Writers = WRITERS,
  replacing?: ReplaceHint,
): Promise<Materialized | null> {
  const workplace: Workplace = { context, lookAround, writers, replacing };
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
      const { regionIds, style, markdown, title, size } = proposal;
      return replace(id, regionIds, style, { kind: 'markdown', markdown, title }, size, workplace);
    }
    case 'move':
      return materializeMove(proposal, workplace);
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
  { context, lookAround, writers, replacing }: Workplace,
): Promise<Materialized> {
  const before = lookAround();
  const exceptIds: ElementId[] = replacing?.target.map((t) => t.id) ?? [];
  const frameInside =
    placement === 'inside'
      ? (insideArea(anchor, context, before.scene, exceptIds) ?? undefined)
      : placement === 'auto' && replacing?.area
        ? (enclosingInterior(replacing.area, exceptIds, before.scene) ?? undefined)
        : undefined;
  const fillFree =
    !frameInside && size === 'fill' ? freeRoomFor(anchor, context, before, exceptIds) : undefined;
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
    {
      style,
      width,
      size,
      currentLetter: replacing?.letterHeight,
      place,
      maxWidth,
      fitInside,
      surroundingLetter,
      surroundings: before,
    },
    writers,
  );

  const surroundings = lookAround();
  const takesBack = [
    ...earlierVersions(data.title, context, surroundings.pending),
    ...(replacing?.eraseProposalId ? [replacing.eraseProposalId] : []),
  ];
  const cleared = without(surroundings, takesBack);
  const position = fitInside
    ? placeInside(result.size, fitInside, cleared.pending, surroundings.scene)
    : replacing?.area && placement === 'auto'
      ? findRoomInPlaceOf(replacing.area, exceptIds, result.size, cleared)
      : findPosition(result.size, anchor, placement, context, cleared, exceptIds);

  const content = result.placeAt(position);
  if (replacing && replacing.target.length > 0) {
    return {
      proposal: { id, kind: 'replace', ...content, target: replacing.target, showsOriginal: false },
      takesBack,
    };
  }
  return { proposal: { id, kind: 'add', ...content }, takesBack };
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
    return replace(id, [blockId], 'typed', data, undefined, workplace);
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
  size: SizeHint | undefined,
  workplace: Workplace,
): Promise<Materialized> {
  const { context, lookAround, writers } = workplace;
  const before = lookAround();
  const beforeOriginal = findOriginal(regionIds, context, before);
  const area = beforeOriginal.area;
  if (!area) {
    // The user erased the original during the run. The clean version is still what they asked for.
    const anchor = { regionId: regionIds[0] };
    return addNew({ id, style, anchor, placement: 'auto', size }, data, workplace);
  }
  const beforeIds = beforeOriginal.elements.map((element) => element.id);
  const beforeEnclosing = enclosingInterior(area, beforeIds, before.scene);
  const fillFree =
    !beforeEnclosing && size === 'fill'
      ? freeRoomFor({ regionId: regionIds[0] }, context, before, beforeIds)
      : undefined;
  const fitInside = beforeEnclosing ?? fillFree;
  const surroundingLetter = beforeEnclosing
    ? surroundingWritingHeight(beforeEnclosing, before.scene, before.zoom)
    : null;
  const [onlyPending] = beforeOriginal.pending;
  const currentLetter =
    onlyPending && 'elements' in onlyPending
      ? currentLetterOf(
          onlyPending.elements,
          'letterHeight' in onlyPending ? onlyPending.letterHeight : undefined,
        )
      : currentLetterOf(beforeOriginal.elements);
  const options = {
    style,
    size,
    currentLetter,
    place: {
      anchor: fitInside ?? area,
      strokes: strokesOf(before.scene),
      lines: readLines(beforeOriginal.elements.filter((element) => element.type === 'stroke')),
    },
    originalWidth: fitInside || size ? undefined : area.width,
    fitInside,
    surroundingLetter,
  };
  const result = await composeResult(data, { ...options, surroundings: before }, writers);

  const surroundings = lookAround();
  const { elements, pending, area: currentArea } = findOriginal(regionIds, context, surroundings);
  const takesBack = pending.map((earlier) => earlier.id);
  const elementIds = elements.map((element) => element.id);
  const enclosing = enclosingInterior(currentArea ?? area, elementIds, surroundings.scene);
  const targetBox = enclosing ?? fillFree;
  const position = targetBox
    ? placeInside(
        result.size,
        targetBox,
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
