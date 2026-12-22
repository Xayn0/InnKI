/**
 * Turns a proposal from the server into something the canvas can show. The AI decides what to
 * write and which side it would like; the position is worked out here, so that a result lands next
 * to the work it belongs to and never on top of anything.
 */
import { nanoid } from 'nanoid';
import { sizeBlock } from '@/features/blocks';
import {
  findPlacement,
  rectsIntersect,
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
import { markedArea, noteSize, occupiedAreas } from './footprint';
import type { PendingProposal } from './PendingProposal';
import { fallbackAnchor, resolveAnchor } from './resolveAnchor';

/** What is on and around the paper at one moment. */
export interface Surroundings {
  scene: SceneData;
  viewport: Rect;
  pending: readonly PendingProposal[];
}

/** The user keeps writing during a run, so this is read right before something is placed. */
type LookAround = () => Surroundings;

type SizeBlock = (data: BlockData, hint?: WidthHint) => Promise<Size>;

const NOTE_GAP = 12;
/** An arrow needs some distance between the note and its target to be visible. */
const ARROW_GAP = 40;
/** Size of the accept and reject buttons at 100% zoom, and what the usual gap lacks for them. */
const CONTROLS = { width: 140, height: 48, extraGap: 26 };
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
  { scene, pending, viewport }: Surroundings,
): Point {
  const place = resolveAnchor(anchor, context, scene) ?? fallbackAnchor(context, scene);
  const request: PlacementRequest = {
    anchor: place?.rect ?? startOfPaper(viewport),
    size,
    obstacles: occupiedAreas(scene, pending),
    preferred,
    viewport,
  };
  const position = findPlacement(request);
  if (!coversWithControls(position, request)) return position;

  // Right below other content, the accept and reject buttons would cover it. Leave room for them,
  // but not at the price of a worse place: the buttons go away, the content stays.
  const roomy = { ...size, height: size.height + CONTROLS.extraGap };
  const { x, y } = findPlacement({ ...request, size: roomy });
  const isSameSpot = Math.hypot(x - position.x, y - position.y) < CONTROLS.extraGap;
  return isSameSpot ? { x, y: y + CONTROLS.extraGap } : position;
}

/** Whether the buttons above the top-right corner of a ghost would hide something. */
function coversWithControls(position: Point, { size, anchor, obstacles }: PlacementRequest) {
  const controls = {
    x: position.x + size.width - CONTROLS.width,
    y: position.y - CONTROLS.height,
    width: CONTROLS.width,
    height: CONTROLS.height,
  };
  return [anchor, ...obstacles].some((area) => rectsIntersect(area, controls));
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
  { id, blockId, markdown }: Extract<CanvasProposal, { kind: 'edit' }>,
  context: RunContext,
  lookAround: LookAround,
  measure: SizeBlock,
): Promise<PendingProposal> {
  const block = lookAround().scene.elements[blockId];
  if (block?.type !== 'block') {
    // The block was deleted during the run. The new version is still an answer to the user.
    const data: BlockData = { kind: 'markdown', markdown };
    const size = await measure(data);
    const position = findPosition(size, { regionId: blockId }, 'auto', context, lookAround());
    return { id, kind: 'add', element: newBlock(data, size, position) };
  }

  const data: BlockData = { kind: 'markdown', markdown, title: block.data.title };
  const size = await measure(data, block.width > 420 ? 'wide' : 'medium');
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
  { scene, pending, viewport }: Surroundings,
): PendingProposal | null {
  const place = resolveAnchor(target, context, scene);
  // A mark in the wrong place is worse than none.
  if (!place) return null;

  const { rect, elementIds } = place;
  const notePosition =
    note === undefined
      ? undefined
      : findPlacement({
          anchor: markedArea(style, rect),
          size: noteSize(note),
          obstacles: occupiedAreas(scene, pending),
          preferred: 'right',
          gap: style === 'arrow' ? ARROW_GAP : NOTE_GAP,
          viewport,
        });
  return {
    id,
    kind: 'mark',
    element: {
      id: nanoid(),
      type: 'annotation',
      author: 'ai',
      createdAt: Date.now(),
      ...rect,
      style,
      color: AI_INK,
      note,
      noteOffset: notePosition && { x: notePosition.x - rect.x, y: notePosition.y - rect.y },
    },
    target: elementIds.flatMap((elementId) => {
      const element = scene.elements[elementId];
      return element ? [{ id: elementId, x: element.x, y: element.y }] : [];
    }),
  };
}
