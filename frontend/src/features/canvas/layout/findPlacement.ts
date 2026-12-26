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
  anchor: Rect;

  size: Size;

  obstacles: Rect[];
  preferred: PlacementSide;

  gap?: number | Gap;

  viewport?: Rect;

  leftEdge?: number;

  scale?: number;

  corner?: Point;
}

export interface Gap {
  x: number;
  y: number;
}

export interface Limits {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Side = Exclude<PlacementSide, 'auto'>;

const DEFAULT_GAP = 24;

const SIDES_BY_PREFERENCE: Record<Side, readonly Side[]> = {
  right: ['right', 'below', 'left', 'above'],
  below: ['below', 'right', 'left', 'above'],
  left: ['left', 'below', 'right', 'above'],
  above: ['above', 'right', 'left', 'below'],
};

const DISTANCE_COST = 1.5;

const SLIDE_COST = 0.5;

const SLIDE_COST_IN_TEXT = 2;

const SIDE_COST_REQUESTED = [0, 160, 200, 240] as const;

const SIDE_COST_AUTO = [0, 40, 180, 220] as const;

const OFFSCREEN_COST = 600;

const CUT_OFF_COST = 200;

const NEGLIGIBLE_SHARE = 0.02;

const SLIDE_STEPS = 10;

const EPSILON = 0.001;

export function findPlacement(request: PlacementRequest): Point {
  return cheapestSpot(request, ENDLESS) ?? { x: request.anchor.x, y: rectBottom(request.anchor) };
}

export function findPlacementIn(area: Limits, request: PlacementRequest): Point | null {
  return cheapestSpot(request, area);
}

const ENDLESS: Limits = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };

function cheapestSpot(request: PlacementRequest, area: Limits): Point | null {
  const { anchor, size, obstacles, preferred, viewport, leftEdge, scale = 1, corner } = request;
  const { gap = DEFAULT_GAP } = request;
  const blocked = [anchor, ...obstacles].map((rect) => withGap(rect, gap));
  const sideCosts = preferred === 'auto' ? SIDE_COST_AUTO : SIDE_COST_REQUESTED;
  const sides = SIDES_BY_PREFERENCE[preferred === 'auto' ? naturalSide(size) : preferred];
  const allowed: Limits = {
    ...area,
    left: Math.max(area.left, corner?.x ?? -Infinity),
    top: Math.max(area.top, corner?.y ?? -Infinity),
  };

  let best: { position: Point; cost: number } | null = null;
  for (const [rank, side] of sides.entries()) {
    const continuesText = leftEdge !== undefined && (side === 'below' || side === 'above');
    const beside = continuesText ? { ...anchor, x: leftEdge } : anchor;
    const slideCost = continuesText ? SLIDE_COST_IN_TEXT : SLIDE_COST;
    for (const slide of slideOffsets(side, beside, size, viewport)) {
      const start = startBeside(side, beside, size, slide);
      const onPaper = {
        ...start,
        x: Math.max(start.x, allowed.left),
        y: Math.max(start.y, allowed.top),
      };
      const spot = pushClear(onPaper, side, blocked);
      if (!isWithin(spot, allowed)) continue;
      const cost =
        rectDistance(anchor, spot) * DISTANCE_COST +
        Math.abs(slide) * slideCost +
        (sideCosts[rank] ?? 0) * scale +
        (viewport ? costOutside(spot, viewport) * scale : 0);

      if (!best || cost < best.cost) best = { position: { x: spot.x, y: spot.y }, cost };
    }
  }
  return best?.position ?? null;
}

function withGap(rect: Rect, gap: number | Gap): Rect {
  const { x, y } = typeof gap === 'number' ? { x: gap, y: gap } : gap;
  return {
    x: rect.x - x,
    y: rect.y - y,
    width: rect.width + 2 * x,
    height: rect.height + 2 * y,
  };
}

function isWithin(rect: Rect, { left, top, right, bottom }: Limits): boolean {
  return (
    rect.x >= left - EPSILON &&
    rect.y >= top - EPSILON &&
    rectRight(rect) <= right + EPSILON &&
    rectBottom(rect) <= bottom + EPSILON
  );
}

function naturalSide(size: Size): Side {
  return size.width > size.height * 1.6 ? 'below' : 'right';
}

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
