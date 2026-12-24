/** Finds the place for a new block, and for the new version of something that is already there. */
import {
  findPlacement,
  findPlacementIn,
  inflateRect,
  rectBottom,
  rectCenter,
  rectContainsRect,
  rectRight,
  rectsIntersect,
  type CanvasElement,
  rectUnion,
  type ElementId,
  type Limits,
  type PlacementRequest,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import type { RunContext } from '../context/buildRunContext';
import { NEW_SECTION, type Anchor, type Placement } from '../protocol';
import { occupiedAreas, proposalArea } from './footprint';
import { letterHeightNear, USUAL_LETTER, usualLetterHeight } from './handwritingNear';
import { EVERYWHERE } from '../page/readPage';
import { hasWalledInterior, innerBoxContaining, innerBoxOf } from './innerBox';
import { findPagePlace, strokesOf, type PagePlace } from './pagePlace';
import { changesAnyOf, type PendingProposal } from './PendingProposal';
import { resolveContainer } from './resolveAnchor';

/** What is on and around the paper at one moment. */
export interface Surroundings {
  scene: SceneData;
  viewport: Rect;
  /** Screen pixels per world unit. */
  zoom: number;
  pending: readonly PendingProposal[];
  /** The upper left corner of the paper. Without one, the paper goes on in every direction. */
  corner?: Point;
}

/* These distances are in heights of a capital letter, so they fit small and large writing. */

/** Beside the work, and beside anything else. */
const SIDE_GAP = 1.5;
/** Below the work, if the lines there do not show how much space the user leaves. */
const LINE_GAP = 0.8;
const LINE_GAPS = { min: 0.4, max: 1.4 };
/** A new version may come as close to its neighbors as handwriting does. */
const NEIGHBOR_GAP = 0.35;
/** Added to that around other sections, or the result would seem to be a part of them. */
const SECTION_MARGIN = 0.8;
/** From a line that divides the page. */
const DIVIDER_MARGIN = 0.4;
/** Above a new section: clearly more than between two lines. */
const NEW_SECTION_GAP = 3;
/** With less room than this beside the work, nobody would write there. */
const NARROWEST = 10;

/** Between two results in the same drawn box, in world units. */
const INSIDE_GAP = 8;

/** Safe interior rectangle for `placement === 'inside'`, or null if no container resolves. */
export function insideArea(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
  exceptIds: readonly ElementId[] = [],
): Rect | null {
  const container = resolveContainer(anchor, context, scene);
  if (!container) return null;
  // When a model supplies a rough sub-box inside an empty drawn frame, expand to the true frame.
  if (container.whole && !hasWalledInterior(container.rect, scene, exceptIds)) {
    const expanded = innerBoxContaining(
      container.whole,
      rectCenter(container.rect),
      scene,
      exceptIds,
    );
    if (expanded) return expanded;
  }
  return innerBoxOf(container.rect, scene, exceptIds);
}

/** Free room of the section or visible screen for `size: 'fill'` outside a drawn frame. */
export function freeRoomFor(
  anchor: Anchor,
  context: RunContext,
  surroundings: Surroundings,
  exceptIds: readonly ElementId[] = [],
): Rect {
  const { scene, viewport, corner } = surroundings;
  const place = findPagePlace(anchor, context, scene);
  const enclosure = place?.section?.enclosure ?? EVERYWHERE;
  const left = Math.max(viewport.x, enclosure.left, corner?.x ?? -Infinity);
  const top = Math.max(viewport.y, enclosure.top, corner?.y ?? -Infinity);
  const right = Math.min(rectRight(viewport), enclosure.right);
  const bottom = Math.min(rectBottom(viewport), enclosure.bottom);
  const bounded: Rect =
    right > left && bottom > top
      ? { x: left, y: top, width: right - left, height: bottom - top }
      : viewport;
  return innerBoxOf(bounded, scene, exceptIds);
}

/** Next to (or inside) the work that `anchor` names, on the preferred side if possible. */
export function findPosition(
  size: Size,
  anchor: Anchor,
  preferred: Placement,
  context: RunContext,
  surroundings: Surroundings,
  /** Elements that are about to move out of the way. */
  except: readonly ElementId[] = [],
): Point {
  const { scene, pending, viewport, corner } = surroundings;
  if (preferred === 'inside') {
    const inner = insideArea(anchor, context, scene, except);
    if (inner) return placeInside(size, inner, pending, scene);
  }
  const obstacles = occupiedAreas(scene, pending, except);
  const place = findPagePlace(anchor, context, scene);
  if (!place) {
    const start = startOfPaper(viewport, corner);
    return findPlacement({ anchor: start, size, obstacles, preferred: 'auto', viewport, corner });
  }

  const letter = letterAt(place, surroundings);
  const leftEdge = Math.max(place.lines?.leftEdge ?? place.anchor.x, corner?.x ?? -Infinity);
  if (anchor.regionId === NEW_SECTION) return startOfSection(leftEdge, obstacles, letter);
  const side = sideFor(anchor, preferred, context);
  const request: PlacementRequest = {
    anchor: place.anchor,
    size,
    obstacles: [
      ...obstacles,
      ...place.others.map((bounds) => inflateRect(bounds, SECTION_MARGIN * letter)),
    ],
    preferred: side,
    gap: { x: SIDE_GAP * letter, y: lineGap(place, letter) },
    // The next lines belong below the last one, even where the screen ends.
    viewport: side === 'below' ? undefined : viewport,
    leftEdge,
    scale: letter / USUAL_LETTER,
    corner,
  };
  // Unless it is asked for, a page does not grow to the left or upwards.
  const page = side === 'left' || side === 'above' ? null : rectUnion(obstacles);
  return (
    findPlacementIn(roomAround(place, page, letter), request) ??
    // The section is full. Crossing a line would be worse than going on below everything.
    startOfSection(leftEdge, obstacles, letter)
  );
}

/** How wide a result can get in the section of the page that it belongs to. */
export function widthInSection(
  anchor: Anchor,
  preferred: Placement,
  context: RunContext,
  surroundings: Surroundings,
): number {
  const place = findPagePlace(anchor, context, surroundings.scene);
  if (!place?.section) return Infinity;
  const letter = letterAt(place, surroundings);
  const right = place.section.area.right - SIDE_GAP * letter;
  const beside = right - rectRight(place.anchor) - SIDE_GAP * letter;
  const below = right - (place.lines?.leftEdge ?? place.anchor.x);
  const isBeside = sideFor(anchor, preferred, context) !== 'below' && beside > NARROWEST * letter;
  return Math.max(isBeside ? beside : below, NARROWEST * letter);
}

/** Whoever names a section and no side wants to add to it, which happens at its end. */
function sideFor({ regionId = '' }: Anchor, preferred: Placement, { sections }: RunContext) {
  if (preferred !== 'auto' && preferred !== 'inside') return preferred;
  return sections.has(regionId) ? 'below' : 'auto';
}

/** The height of the capitals at a place, or on an empty page of those that would look usual there. */
export function letterAt(
  place: Pick<PagePlace, 'anchor' | 'strokes'> | null,
  { scene, viewport, zoom }: Surroundings,
): number {
  const { anchor, strokes } = place ?? { anchor: viewport, strokes: [] };
  return letterHeightNear(anchor, strokes, usualLetterHeight(anchor, scene, zoom));
}

function lineGap({ lines }: PagePlace, letter: number): number {
  const gap = lines?.gap ?? LINE_GAP * letter;
  return clamp(gap, LINE_GAPS.min * letter, LINE_GAPS.max * letter);
}

/** The section up to the lines around it, or to where the `page` starts. */
function roomAround({ section }: PagePlace, page: Rect | null, letter: number): Limits {
  const margin = DIVIDER_MARGIN * letter;
  const { left, top, right, bottom } = section?.enclosure ?? EVERYWHERE;
  return {
    left: Math.max(left, page?.x ?? left),
    top: Math.max(top, page?.y ?? top),
    right: right - margin,
    bottom: bottom - margin,
  };
}

/** Below everything, as on a page that somebody fills from top to bottom. */
function startOfSection(x: number, occupied: readonly Rect[], letter: number): Point {
  const bottom = occupied.reduce((lowest, area) => Math.max(lowest, rectBottom(area)), -Infinity);
  return { x, y: bottom + NEW_SECTION_GAP * letter };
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
      { x: inner.x, y: rectBottom(ghost) + INSIDE_GAP },
      { x: rectRight(ghost) + INSIDE_GAP, y: ghost.y },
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
export function startOfPaper(viewport: Rect, corner?: Point): Rect {
  return {
    x: Math.max(viewport.x + viewport.width * 0.1, corner?.x ?? -Infinity),
    y: Math.max(viewport.y + viewport.height * 0.15, corner?.y ?? -Infinity),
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
  surroundings: Surroundings,
): Point {
  const { scene, pending, viewport, corner } = surroundings;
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
  const letter = letterAt({ anchor: original, strokes: strokesOf(scene) }, surroundings);
  return findPlacement({
    anchor: { x: original.x, y: original.y, width: 0, height: 0 },
    size,
    obstacles: [...writing, ...paper],
    preferred: 'auto',
    gap: NEIGHBOR_GAP * letter,
    viewport,
    scale: letter / USUAL_LETTER,
    corner,
  });
}

function isPaper({ type }: CanvasElement): boolean {
  return type === 'pdf-page' || type === 'image';
}
