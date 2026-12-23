/** Finds the place for a new block, and for the new version of something that is already there. */
import {
  findPlacement,
  pickElements,
  rectBottom,
  rectContainsRect,
  rectsIntersect,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type PlacementRequest,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import type { Anchor, Placement } from '../protocol';
import { occupiedAreas } from './footprint';
import { changesAnyOf, type PendingProposal } from './PendingProposal';
import { resolveNeighbor } from './resolveAnchor';

/** What is on and around the paper at one moment. */
export interface Surroundings {
  scene: SceneData;
  viewport: Rect;
  /** Screen pixels per world unit. */
  zoom: number;
  pending: readonly PendingProposal[];
}

/** Space for the accept and reject buttons above a ghost, in screen pixels at any zoom. */
const CONTROLS = { width: 140, height: 50 };
/** A new version may come as close to its neighbors as handwriting does. */
const NEIGHBOR_GAP = 8;

/** Next to the work that `anchor` names, on the preferred side if possible. */
export function findPosition(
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

/**
 * Where the original is, unless the new version is so large that it would cover something else
 * there. Then as close to it as possible.
 */
export function findRoomInPlaceOf(
  originalIds: readonly ElementId[],
  size: Size,
  { scene, pending, viewport }: Surroundings,
): Point {
  const original = rectUnion(pickElements(scene, originalIds));
  if (!original) throw new Error('There is no original to take the place of.');

  // An earlier proposal for the same work is about to be replaced by this one.
  const otherPending = pending.filter((proposal) => !changesAnyOf(proposal, originalIds));
  const paper = Object.values(scene.elements).filter(isPaper);
  const paperIds = paper.map(({ id }) => id);
  const writing = occupiedAreas(scene, otherPending, [...originalIds, ...paperIds]);

  const inPlace = { x: original.x, y: original.y, ...size };
  const isFree = (areas: readonly Rect[]) => !areas.some((area) => rectsIntersect(area, inPlace));
  // What is written on a page covers a spot of it already. Covering more could hide its print.
  if (isFree(writing) && (rectContainsRect(original, inPlace) || isFree(paper))) {
    return { x: inPlace.x, y: inPlace.y };
  }
  return findPlacement({
    anchor: { x: original.x, y: original.y, width: 0, height: 0 },
    size,
    obstacles: [...writing, ...paper],
    preferred: 'auto',
    gap: NEIGHBOR_GAP,
    viewport,
  });
}

function isPaper({ type }: CanvasElement): boolean {
  return type === 'pdf-page' || type === 'image';
}
