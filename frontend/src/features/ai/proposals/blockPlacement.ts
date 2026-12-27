import {
  findPlacement,
  findPlacementIn,
  inflateRect,
  pickElements,
  rectArea,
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
import {
  letterHeightNear,
  USUAL_LETTER,
  usualLetterHeight,
  writingStrokesOf,
} from './handwritingNear';
import { EVERYWHERE } from '../page/readPage';
import { hasWalledInterior, innerBoxAround, innerBoxOf } from './innerBox';
import { findPagePlace, strokesOf, type PagePlace } from './pagePlace';
import { changesAnyOf, type PendingProposal } from './PendingProposal';
import { resolveContainer } from './resolveAnchor';

export interface Surroundings {
  scene: SceneData;
  viewport: Rect;

  zoom: number;
  pending: readonly PendingProposal[];

  corner?: Point;
}

const SIDE_GAP = 1.5;

const LINE_GAP = 0.8;
const LINE_GAPS = { min: 0.4, max: 1.4 };

const NEIGHBOR_GAP = 0.35;

const SECTION_MARGIN = 0.8;

const DIVIDER_MARGIN = 0.4;

const NEW_SECTION_GAP = 3;

const NARROWEST = 10;

const INSIDE_GAP = 8;

export function isExplicitSubBox(anchor: Anchor, context: RunContext, scene: SceneData): boolean {
  const container = resolveContainer(anchor, context, scene);
  if (!container?.isExplicitBox || container.isFrame) return false;
  if (!container.whole) return true;
  const expanded = innerBoxAround(container.whole, rectCenter(container.rect), scene);
  return !(
    expanded !== null &&
    rectArea(expanded) >= rectArea(container.whole) * 0.5 &&
    rectContainsRect(inflateRect(expanded, 12), container.rect)
  );
}

function insetSubBox(box: Rect): Rect {
  const pad = Math.min(Math.min(box.width, box.height) * 0.06, box.width * 0.2, box.height * 0.2);
  return {
    x: box.x + pad,
    y: box.y + pad,
    width: Math.max(1, box.width - 2 * pad),
    height: Math.max(1, box.height - 2 * pad),
  };
}

export function insideArea(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
  exceptIds: readonly ElementId[] = [],
): Rect | null {
  const container = resolveContainer(anchor, context, scene);
  if (!container) return null;
  if (container.isExplicitBox && !container.isFrame) {
    if (container.whole) {
      const expanded = innerBoxAround(
        container.whole,
        rectCenter(container.rect),
        scene,
        exceptIds,
      );
      if (
        expanded &&
        rectArea(expanded) >= rectArea(container.whole) * 0.5 &&
        rectContainsRect(inflateRect(expanded, 12), container.rect)
      ) {
        return expanded;
      }
    }
    const cleared = innerBoxOf(container.rect, scene, exceptIds);
    if (
      cleared.width >= container.rect.width * 0.4 &&
      cleared.height >= container.rect.height * 0.4
    ) {
      return cleared;
    }
    return insetSubBox(container.rect);
  }

  if (container.whole && !hasWalledInterior(container.rect, scene, exceptIds)) {
    const expanded = innerBoxAround(container.whole, rectCenter(container.rect), scene, exceptIds);
    if (expanded) return expanded;
  }
  return innerBoxOf(container.rect, scene, exceptIds);
}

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

export function findPosition(
  size: Size,
  anchor: Anchor,
  preferred: Placement,
  context: RunContext,
  surroundings: Surroundings,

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
  const rawLeftEdge = Math.max(place.lines?.leftEdge ?? place.anchor.x, corner?.x ?? -Infinity);
  if (anchor.regionId === NEW_SECTION) {
    const sectionLeft =
      rawLeftEdge < viewport.x ? Math.max(viewport.x + 24, corner?.x ?? -Infinity) : rawLeftEdge;
    return startOfSection(sectionLeft, obstacles, letter);
  }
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
    viewport: side === 'below' ? undefined : viewport,
    leftEdge: rawLeftEdge,
    scale: letter / USUAL_LETTER,
    corner,
  };

  const page = side === 'left' || side === 'above' ? null : rectUnion(obstacles);
  return (
    findPlacementIn(roomAround(place, page, letter), request) ??
    startOfSection(rawLeftEdge, obstacles, letter)
  );
}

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

function sideFor({ regionId = '' }: Anchor, preferred: Placement, { sections }: RunContext) {
  if (preferred !== 'auto' && preferred !== 'inside') return preferred;
  return sections.has(regionId) ? 'below' : 'auto';
}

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

function startOfSection(x: number, occupied: readonly Rect[], letter: number): Point {
  const bottom = occupied.reduce((lowest, area) => Math.max(lowest, rectBottom(area)), -Infinity);
  return { x, y: bottom + NEW_SECTION_GAP * letter };
}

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

export function startOfPaper(viewport: Rect, corner?: Point): Rect {
  return {
    x: Math.max(viewport.x + viewport.width * 0.1, corner?.x ?? -Infinity),
    y: Math.max(viewport.y + viewport.height * 0.15, corner?.y ?? -Infinity),
    width: 0,
    height: 0,
  };
}

export function findRoomInPlaceOf(
  original: Rect,
  originalIds: readonly ElementId[],
  size: Size,
  surroundings: Surroundings,
  ignoreMatchingPending = true,
): Point {
  const { scene, pending, viewport, corner } = surroundings;

  const otherPending = ignoreMatchingPending
    ? pending.filter((proposal) => !changesAnyOf(proposal, originalIds))
    : pending;
  const paper = Object.values(scene.elements).filter(isPaper);
  const paperIds = paper.map(({ id }) => id);
  const writing = occupiedAreas(scene, otherPending, [...originalIds, ...paperIds]);

  const isValidSpot = (spot: Point) => {
    if (spot.x < (corner?.x ?? -Infinity) || spot.y < (corner?.y ?? -Infinity)) return false;
    const rect = { x: spot.x, y: spot.y, ...size };
    const writingFree = !writing.some((area) => rectsIntersect(area, rect));
    return (
      writingFree &&
      (rectContainsRect(original, rect) || !paper.some((area) => rectsIntersect(area, rect)))
    );
  };

  const originSpot: Point = { x: original.x, y: original.y };
  if (isValidSpot(originSpot)) return originSpot;

  const originalElements = pickElements(scene, originalIds);
  const letter = letterAt(
    { anchor: original, strokes: writingStrokesOf(originalElements, strokesOf(scene)) },
    surroundings,
  );
  const gap = NEIGHBOR_GAP * letter;
  const inPlace = { x: original.x, y: original.y, ...size };
  const hits = writing.filter((area) => rectsIntersect(area, inPlace));
  const candidates: Point[] = [];
  if (hits.length > 0) {
    candidates.push(
      { x: Math.max(...hits.map(rectRight)) + gap, y: original.y },
      { x: original.x, y: Math.max(...hits.map(rectBottom)) + gap },
    );
  }
  const topmost = originalElements.toSorted((a, b) => a.y - b.y || a.x - b.x)[0];
  if (topmost) candidates.push({ x: topmost.x, y: topmost.y });
  const bestInPlace = candidates
    .filter((spot) => isValidSpot(spot) && rectsIntersect({ ...spot, ...size }, original))
    .toSorted(
      (a, b) =>
        Math.hypot(a.x - original.x, a.y - original.y) -
        Math.hypot(b.x - original.x, b.y - original.y),
    )[0];
  if (bestInPlace) return bestInPlace;

  return findPlacement({
    anchor: { x: original.x, y: original.y, width: 0, height: 0 },
    size,
    obstacles: [...writing, ...paper],
    preferred: 'auto',
    gap,
    viewport,
    scale: letter / USUAL_LETTER,
    corner,
  });
}

function isPaper({ type }: CanvasElement): boolean {
  return type === 'pdf-page' || type === 'image';
}
