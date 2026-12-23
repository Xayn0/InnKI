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
  rectBottom,
  rectsIntersect,
  type AnnotationElement,
  type BlockData,
  type BlockElement,
  type PlacementRequest,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { RunContext } from '../context/buildRunContext';
import type { Anchor, CanvasProposal, Placement, WidthHint } from '../protocol';
import { occupiedAreas } from './footprint';
import type { PendingProposal } from './PendingProposal';
import { resolveAnchor, resolveNeighbor } from './resolveAnchor';

/** What is on and around the paper at one moment. */
export interface Surroundings {
  scene: SceneData;
  viewport: Rect;
  /** Screen pixels per world unit. */
  zoom: number;
  pending: readonly PendingProposal[];
}

/** The user keeps writing during a run, so this is read right before something is placed. */
type LookAround = () => Surroundings;

type SizeBlock = (data: BlockData, hint?: WidthHint) => Promise<Size>;

const NOTE_GAP = 12;
/** An arrow needs some distance between the note and its target to be visible. */
const ARROW_GAP = 40;
/** Space for the accept and reject buttons above a ghost, in screen pixels at any zoom. */
const CONTROLS = { width: 140, height: 50 };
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
    case 'erase': {
      const { scene } = lookAround();
      const elementIds = proposal.regionIds
        .flatMap((regionId) => context.regions.get(regionId)?.elementIds ?? [])
        // Locked elements are the pages of a PDF, which are not the AI's to remove.
        .filter((elementId) => scene.elements[elementId] && !scene.elements[elementId].locked);
      return elementIds.length > 0 ? { id, kind: 'erase', elementIds } : null;
    }
    default:
      return assertNever(proposal);
  }
}

/* ------------------------------------------- Blocks ------------------------------------------- */

function findPosition(
  size: Size,
  anchor: Anchor,
  preferred: Placement,
  context: RunContext,
  { scene, pending, viewport, zoom }: Surroundings,
): Point {
  const place = resolveNeighbor(anchor, context, scene);
  const request: PlacementRequest = {
    anchor: place?.rect ?? startOfPaper(viewport),
    size,
    obstacles: occupiedAreas(scene, pending),
    preferred,
    viewport,
  };
  const position = findPlacement(request);

  // Right below other content, the accept and reject buttons would cover it. Move down to leave
  // room for them, unless something is in the way: the buttons go away, the content stays.
  const controls = {
    x: position.x + size.width - CONTROLS.width / zoom,
    y: position.y - CONTROLS.height / zoom,
    width: CONTROLS.width / zoom,
    height: CONTROLS.height / zoom,
  };
  const occupied = [request.anchor, ...request.obstacles];
  const covered = occupied.filter((area) => rectsIntersect(area, controls));
  if (covered.length === 0) return position;
  const lower = { ...position, y: Math.max(...covered.map(rectBottom)) + controls.height };
  const isFree = !occupied.some((area) => rectsIntersect(area, { ...lower, ...size }));
  return isFree ? lower : position;
}

/** On an empty canvas, results start near the top left of the screen, as on a blank sheet. */
function startOfPaper(viewport: Rect): Rect {
  return {
    x: viewport.x + viewport.width * 0.1,
    y: viewport.y + viewport.height * 0.15,
    width: 0,
    height: 0,
  };
}

function newBlock(data: BlockData, size: Size, position: Point): BlockElement {
  return {
    id: nanoid(),
    type: 'block',
    author: 'ai',
    createdAt: Date.now(),
    data,
    ...position,
    ...size,
  };
}

async function edit(
  { id, blockId, markdown, title }: Extract<CanvasProposal, { kind: 'edit' }>,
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
  const position = findRoomForNewVersion(block, size, lookAround());
  return {
    id,
    kind: 'edit',
    blockId,
    data,
    size,
    offset: { x: position.x - block.x, y: position.y - block.y },
    replacement: newBlock(data, size, position),
  };
}

/** The old place, unless the block grew so much that it would cover something there. */
function findRoomForNewVersion(
  block: BlockElement,
  size: Size,
  { scene, pending, viewport }: Surroundings,
): Point {
  const others = Object.entries(scene.elements).filter(([id]) => id !== block.id);
  const obstacles = occupiedAreas({ ...scene, elements: Object.fromEntries(others) }, pending);
  const inPlace = { x: block.x, y: block.y, ...size };
  if (!obstacles.some((obstacle) => rectsIntersect(obstacle, inPlace))) return inPlace;
  return findPlacement({
    anchor: { x: block.x, y: block.y, width: 0, height: 0 },
    size,
    obstacles,
    preferred: 'auto',
    viewport,
  });
}

/* -------------------------------------------- Marks ------------------------------------------- */

function mark(
  { id, target, style, note }: Extract<CanvasProposal, { kind: 'annotate' }>,
  context: RunContext,
  { scene, pending }: Surroundings,
): PendingProposal | null {
  const place = resolveAnchor(target, context, scene);
  // A mark in the wrong place is worse than none.
  if (!place) return null;

  const { rect, elementIds } = place;
  const bare: AnnotationElement = {
    id: nanoid(),
    type: 'annotation',
    author: 'ai',
    createdAt: Date.now(),
    ...rect,
    style,
    color: AI_INK,
  };
  return {
    id,
    kind: 'mark',
    element: note ? withNote(bare, note, occupiedAreas(scene, pending)) : bare,
    target: elementIds.flatMap((elementId) => {
      const element = scene.elements[elementId];
      return element ? [{ id: elementId, x: element.x, y: element.y }] : [];
    }),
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
