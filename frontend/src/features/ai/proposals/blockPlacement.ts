/** Finds the place for a new block, and for the new version of something that is already there. */
import {
  findPlacement,
  rectBottom,
  rectContainsRect,
  rectRight,
  rectsIntersect,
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
import { occupiedAreas, proposalArea } from './footprint';
import { innerBoxOf } from './innerBox';
import { changesAnyOf, type PendingProposal } from './PendingProposal';
import { resolveContainer, resolveNeighbor } from './resolveAnchor';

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

/** Safe interior rectangle for `placement === 'inside'`, or null if no container resolves. */
export function insideArea(anchor: Anchor, context: RunContext, scene: SceneData): Rect | null {
  const container = resolveContainer(anchor, context, scene);
  return container ? innerBoxOf(container.rect, scene) : null;
}

/** Next to (or inside) the work that `anchor` names, on the preferred side if possible. */
export function findPosition(
  size: Size,
  anchor: Anchor,
  preferred: Placement,
  context: RunContext,
  { scene, pending, viewport, zoom }: Surroundings,
  /** Elements that are about to move out of the way. */
  except: readonly ElementId[] = [],
): Point {
  if (preferred === 'inside') {
    const inner = insideArea(anchor, context, scene);
    if (inner) return placeInside(size, inner, pending, scene);
  }
  const side = preferred === 'inside' ? 'auto' : preferred;
  const place = resolveNeighbor(anchor, context, scene);
  const request: PlacementRequest = {
    anchor: place?.rect ?? startOfPaper(viewport),
    size,
    obstacles: occupiedAreas(scene, pending, except),
    preferred: side,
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

/** Centers content inside `inner`, nudging around other pending ghosts inside the same box. */
export function placeInside(
  size: Size,
  inner: Rect,
  pending: readonly PendingProposal[],
  scene: SceneData,
): Point {
  const ghosts = pending
    .flatMap((proposal) => proposalArea(proposal, scene) ?? [])
    .filter((area) => rectsIntersect(area, inner) && !rectContainsRect(area, inner));
  const centered: Point = {
    x: inner.x + Math.max(0, (inner.width - size.width) / 2),
    y: inner.y + Math.max(0, (inner.height - size.height) / 2),
  };
  const candidates: Point[] = [
    centered,
    { x: inner.x, y: inner.y },
    ...ghosts.flatMap((ghost): Point[] => [
      { x: inner.x, y: rectBottom(ghost) + NEIGHBOR_GAP },
      { x: rectRight(ghost) + NEIGHBOR_GAP, y: ghost.y },
    ]),
  ];
  const isClear = (spot: Point) => {
    const placed = { ...spot, ...size };
    return !ghosts.some((ghost) => rectsIntersect(ghost, placed));
  };
  return (
    candidates.find((spot) => isClear(spot) && rectContainsRect(inner, { ...spot, ...size })) ??
    candidates.find(isClear) ??
    centered
  );
}

/** On an empty canvas, results start near the top left of the screen, as on a blank sheet. */
export function startOfPaper(viewport: Rect): Rect {
  return {
    x: viewport.x + viewport.width * 0.1,
    y: viewport.y + viewport.height * 0.15,
    width: 0,
    height: 0,
  };
}

/**
 * Where the original is, unless the new version is so large that it would cover something else
 * there. Then as close to it as possible. `originalIds` are the elements that make room.
 */
export function findRoomInPlaceOf(
  original: Rect,
  originalIds: readonly ElementId[],
  size: Size,
  { scene, pending, viewport }: Surroundings,
): Point {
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
