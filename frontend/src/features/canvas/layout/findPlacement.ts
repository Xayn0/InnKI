/**
 * Decides where new content goes, so that AI output lands next to the work it belongs to and
 * never on top of anything.
 *
 * For each side of the anchor, the content is slid along that side in steps. From every step it
 * is pushed straight outwards until it is clear of all obstacles, which always succeeds because
 * obstacles are finite. The cheapest of these free spots wins: close to the anchor, on the
 * preferred side, inside the viewport.
 */
import { assertNever } from '@/shared/lib/assert';
import {
  inflateRect,
  intersection,
  rectArea,
  rectBottom,
  rectDistance,
  rectRight,
  rectsIntersect,
} from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';

export type PlacementSide = 'auto' | 'right' | 'below' | 'left' | 'above';

export interface PlacementRequest {
  /** World rect the new content relates to. */
  anchor: Rect;
  /** Size of the new content in world units. */
  size: Size;
  /** Occupied areas the content must not overlap. */
  obstacles: Rect[];
  preferred: PlacementSide;
  /** Minimum clearance to the anchor and obstacles. Default 24. */
  gap?: number;
  /** Positions completely inside this rect are preferred (soft constraint). */
  viewport?: Rect;
}

type Side = Exclude<PlacementSide, 'auto'>;

const DEFAULT_GAP = 24;

/** Which side to try next when the preferred one is taken. */
const SIDES_BY_PREFERENCE: Record<Side, readonly Side[]> = {
  right: ['right', 'below', 'left', 'above'],
  below: ['below', 'right', 'left', 'above'],
  left: ['left', 'below', 'right', 'above'],
  above: ['above', 'right', 'left', 'below'],
};

/*
 * Costs are in world units, so they read as "how much farther away is still better than ...".
 */
/** Moving away from the anchor often means jumping over unrelated work, so distance is dear. */
const DISTANCE_COST = 1.5;
/** Being out of line with the anchor matters less than being far away. */
const SLIDE_COST = 0.5;
/** Extra cost of the 1st, 2nd, 3rd and 4th choice of side when the caller asked for one. */
const SIDE_COST_REQUESTED = [0, 160, 200, 240] as const;
/** With "auto", the two natural sides (right and below) are nearly equivalent. */
const SIDE_COST_AUTO = [0, 40, 180, 220] as const;
/** Cost of being completely outside the viewport; partly outside costs its share. */
const OFFSCREEN_COST = 600;
/** Extra cost of being cut off at all: a table without its last column is not readable. */
const CUT_OFF_COST = 200;
/** Losing less than this share is losing only the frame. */
const NEGLIGIBLE_SHARE = 0.02;

const SLIDE_STEPS = 10;
/** Absorbs floating point error, so a spot that exactly touches an obstacle counts as free. */
const EPSILON = 0.001;

/** Returns the top-left world position for the new content. */
export function findPlacement(request: PlacementRequest): Point {
  const { anchor, size, obstacles, preferred, gap = DEFAULT_GAP, viewport } = request;
  const blocked = [anchor, ...obstacles].map((rect) => inflateRect(rect, gap));
  const sideCosts = preferred === 'auto' ? SIDE_COST_AUTO : SIDE_COST_REQUESTED;
  const sides = SIDES_BY_PREFERENCE[preferred === 'auto' ? naturalSide(size) : preferred];

  let best = { position: { x: 0, y: 0 }, cost: Infinity };
  sides.forEach((side, rank) => {
    for (const slide of slideOffsets(side, anchor, size, viewport)) {
      const spot = pushClear(startBeside(side, anchor, size, slide), side, blocked);
      const cost =
        rectDistance(anchor, spot) * DISTANCE_COST +
        Math.abs(slide) * SLIDE_COST +
        (sideCosts[rank] ?? 0) +
        (viewport ? costOutside(spot, viewport) : 0);
      // Strictly cheaper only: ties keep the earlier candidate, which makes this deterministic.
      if (cost < best.cost) best = { position: { x: spot.x, y: spot.y }, cost };
    }
  });
  return best.position;
}

/** Tall results read best to the right of the work, wide ones (tables) below it. */
function naturalSide(size: Size): Side {
  return size.width > size.height * 1.6 ? 'below' : 'right';
}

/** The content directly beside the anchor, shifted along that side by `slide`. */
function startBeside(side: Side, anchor: Rect, size: Size, slide: number): Rect {
  switch (side) {
    case 'right':
      return { ...size, x: rectRight(anchor), y: anchor.y + slide };
    case 'left':
      return { ...size, x: anchor.x - size.width, y: anchor.y + slide };
    case 'below':
      return { ...size, x: anchor.x + slide, y: rectBottom(anchor) };
    case 'above':
      return { ...size, x: anchor.x + slide, y: anchor.y - size.height };
    default:
      return assertNever(side);
  }
}

/** Moves `start` away from the anchor until it no longer overlaps any blocked area. */
function pushClear(start: Rect, side: Side, blocked: readonly Rect[]): Rect {
  let spot = start;
  for (;;) {
    const core = inflateRect(spot, -EPSILON);
    const hits = blocked.filter((rect) => rectsIntersect(core, rect));
    if (hits.length === 0) return spot;
    spot = pushPast(spot, side, hits);
  }
}

function pushPast(spot: Rect, side: Side, hits: readonly Rect[]): Rect {
  switch (side) {
    case 'right':
      return { ...spot, x: Math.max(...hits.map(rectRight)) };
    case 'left':
      return { ...spot, x: Math.min(...hits.map((rect) => rect.x)) - spot.width };
    case 'below':
      return { ...spot, y: Math.max(...hits.map(rectBottom)) };
    case 'above':
      return { ...spot, y: Math.min(...hits.map((rect) => rect.y)) - spot.height };
    default:
      return assertNever(side);
  }
}

/**
 * Shifts along a side worth trying, relative to being aligned with the anchor's top or left edge.
 * They range over every position where the content still sits next to the anchor.
 */
function slideOffsets(side: Side, anchor: Rect, size: Size, viewport?: Rect): number[] {
  const sideways = side === 'right' || side === 'left';
  const anchorLength = sideways ? anchor.height : anchor.width;
  const contentLength = sideways ? size.height : size.width;
  const steps = Array.from(
    { length: SLIDE_STEPS + 1 },
    (_, index) => (index / SLIDE_STEPS) * (anchorLength + contentLength) - contentLength,
  );
  const offsets = [0, anchorLength - contentLength, (anchorLength - contentLength) / 2, ...steps];
  if (viewport) {
    // The shift that just brings the content into view along this axis.
    const start = sideways ? anchor.y : anchor.x;
    const viewStart = sideways ? viewport.y : viewport.x;
    const viewEnd = sideways ? rectBottom(viewport) : rectRight(viewport);
    offsets.push(Math.max(viewStart, Math.min(start, viewEnd - contentLength)) - start);
  }
  return offsets;
}

function costOutside(rect: Rect, viewport: Rect): number {
  const visible = intersection(rect, viewport);
  const share = 1 - (visible ? rectArea(visible) / Math.max(rectArea(rect), 1) : 0);
  return share * OFFSCREEN_COST + (share > NEGLIGIBLE_SHARE ? CUT_OFF_COST : 0);
}
