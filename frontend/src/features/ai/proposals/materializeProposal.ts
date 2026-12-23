/**
 * Turns a proposal from the server into something the canvas can show. The AI decides what to
 * write and which side it would like; the position is worked out here, so that a result lands next
 * to the work it belongs to and never on top of anything.
 */
import { nanoid } from 'nanoid';
import { BLOCK_WIDTHS, sizeBlock } from '@/features/blocks';
import {
  findPlacement,
  markBounds,
  noteSize,
  pickElements,
  rectUnion,
  type AnnotationElement,
  type BlockData,
  type BlockElement,
  type CanvasElement,
  type ElementId,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { RunContext } from '../context/buildRunContext';
import type { CanvasProposal, WidthHint } from '../protocol';
import { findPosition, findRoomInPlaceOf, type Surroundings } from './blockPlacement';
import { occupiedAreas } from './footprint';
import type { PendingProposal, TargetElement } from './PendingProposal';
import { resolveAnchor } from './resolveAnchor';

/** The user keeps writing during a run, so this is read right before something is placed. */
type LookAround = () => Surroundings;

type SizeBlock = (data: BlockData, hint?: WidthHint) => Promise<Size>;

type ProposalOf<Kind extends CanvasProposal['kind']> = Extract<CanvasProposal, { kind: Kind }>;

const NOTE_GAP = 12;
/** An arrow needs some distance between the note and its target to be visible. */
const ARROW_GAP = 40;
const AI_INK = 'ink.ai';

/** Resolves to null when there is nothing to propose, e.g. everything to erase is gone. */
export async function materializeProposal(
  proposal: CanvasProposal,
  context: RunContext,
  lookAround: LookAround,
  /** Measures rendered content. Replaced in tests, where nothing is rendered. */
  measure: SizeBlock = sizeBlock,
): Promise<PendingProposal | null> {
  const { id } = proposal;
  switch (proposal.kind) {
    case 'write': {
      const { markdown, title, width, anchor, placement } = proposal;
      const data: BlockData = { kind: 'markdown', markdown, title };
      const size = await measure(data, width);
      const position = findPosition(size, anchor, placement, context, lookAround());
      return { id, kind: 'add', element: newBlock(data, size, position) };
    }
    case 'graph':
    case 'plot': {
      const { title, anchor, placement } = proposal;
      const data: BlockData =
        proposal.kind === 'graph'
          ? { kind: 'graph', graph: proposal.graph, title }
          : { kind: 'plot', plot: proposal.plot, title };
      const size = await measure(data);
      const position = findPosition(size, anchor, placement, context, lookAround());
      return { id, kind: 'add', element: newBlock(data, size, position) };
    }
    case 'annotate':
      return mark(proposal, context, lookAround());
    case 'edit':
      return edit(proposal, context, lookAround, measure);
    case 'replace':
      return replace(proposal, context, lookAround, measure);
    case 'erase': {
      const elements = removableElements(proposal.regionIds, context, lookAround().scene);
      const elementIds = elements.map((element) => element.id);
      return elementIds.length > 0 ? { id, kind: 'erase', elementIds } : null;
    }
    case 'document': {
      const { title, sections } = proposal;
      return { id, kind: 'document', title, sections };
    }
    default:
      return assertNever(proposal);
  }
}

function newBlock(data: BlockData, size: Size, { x, y }: Point): BlockElement {
  return {
    id: nanoid(),
    type: 'block',
    author: 'ai',
    createdAt: Date.now(),
    data,
    x,
    y,
    ...size,
  };
}

function targetOf(elements: readonly CanvasElement[]): TargetElement[] {
  return elements.map(({ id, x, y }) => ({ id, x, y }));
}

/* ---------------------------------------- New versions ---------------------------------------- */

async function edit(
  { id, blockId, markdown, title }: ProposalOf<'edit'>,
  context: RunContext,
  lookAround: LookAround,
  measure: SizeBlock,
): Promise<PendingProposal> {
  const block = lookAround().scene.elements[blockId];
  if (block?.type !== 'block') {
    // The block was deleted during the run. The new version is still an answer to the user.
    const data: BlockData = { kind: 'markdown', markdown, title };
    const size = await measure(data);
    const position = findPosition(size, { regionId: blockId }, 'auto', context, lookAround());
    return { id, kind: 'add', element: newBlock(data, size, position) };
  }

  const data: BlockData = { kind: 'markdown', markdown, title: title ?? block.data.title };
  const size = await measure(data, block.width > BLOCK_WIDTHS.medium ? 'wide' : 'medium');
  // The user may have moved or deleted the block while its new version was measured.
  const surroundings = lookAround();
  const current = surroundings.scene.elements[blockId];
  const position = current ? findRoomInPlaceOf([blockId], size, surroundings) : block;
  const { x, y } = current ?? block;
  return {
    id,
    kind: 'edit',
    blockId,
    data,
    size,
    offset: { x: position.x - x, y: position.y - y },
    replacement: newBlock(data, size, position),
  };
}

async function replace(
  { id, regionIds, markdown, title }: ProposalOf<'replace'>,
  context: RunContext,
  lookAround: LookAround,
  measure: SizeBlock,
): Promise<PendingProposal> {
  const data: BlockData = { kind: 'markdown', markdown, title };
  const area = rectUnion(removableElements(regionIds, context, lookAround().scene));
  const size = await measure(data, widthWithin(area?.width ?? 0));

  const surroundings = lookAround();
  const originals = removableElements(regionIds, context, surroundings.scene);
  if (originals.length === 0) {
    // The user erased the original during the run. The clean version is still what they asked for.
    const anchor = { regionId: regionIds[0] };
    const position = findPosition(size, anchor, 'auto', context, surroundings);
    return { id, kind: 'add', element: newBlock(data, size, position) };
  }
  const originalIds = originals.map((element) => element.id);
  const position = findRoomInPlaceOf(originalIds, size, surroundings);
  return {
    id,
    kind: 'replace',
    element: newBlock(data, size, position),
    target: targetOf(originals),
    showsOriginal: false,
  };
}

/** The widest block that takes no more room than the original did. */
function widthWithin(available: number): WidthHint {
  if (available >= BLOCK_WIDTHS.wide) return 'wide';
  return available >= BLOCK_WIDTHS.medium ? 'medium' : 'narrow';
}

/** What is still there of some regions, without the pages of a PDF, which are not the AI's to remove. */
function removableElements(
  regionIds: readonly string[],
  context: RunContext,
  scene: SceneData,
): CanvasElement[] {
  const elementIds = new Set<ElementId>(
    regionIds.flatMap((regionId) => context.regions.get(regionId)?.elementIds ?? []),
  );
  return pickElements(scene, [...elementIds]).filter((element) => !element.locked);
}

/* -------------------------------------------- Marks ------------------------------------------- */

function mark(
  { id, target, style, note }: ProposalOf<'annotate'>,
  context: RunContext,
  { scene, pending }: Surroundings,
): PendingProposal | null {
  const place = resolveAnchor(target, context, scene);
  // A mark in the wrong place is worse than none.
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
    element: note ? withNote(bare, note, occupiedAreas(scene, pending)) : bare,
    target: targetOf(pickElements(scene, place.elementIds)),
  };
}

/**
 * The note goes right next to its mark, even if that is outside the visible area: farther away, it
 * would seem to be about other work. The view is moved to it afterwards.
 */
function withNote(mark: AnnotationElement, note: string, obstacles: Rect[]): AnnotationElement {
  const isArrow = mark.style === 'arrow';
  const position = findPlacement({
    // An arrow starts at the note, so until then there is only its target to stay clear of.
    anchor: isArrow ? mark : markBounds(mark),
    size: noteSize(note),
    obstacles,
    preferred: 'right',
    gap: isArrow ? ARROW_GAP : NOTE_GAP,
  });
  return { ...mark, note, noteOffset: { x: position.x - mark.x, y: position.y - mark.y } };
}
