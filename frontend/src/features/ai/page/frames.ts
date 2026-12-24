/**
 * Finds the frames that the user has drawn to put something in: a box, a circle or another outline, in
 * one stroke or in several, which rarely meet at the corners. Without this, the sides of such a box
 * are unrelated lines to the AI, and it has no place to go by for "in the rectangle". Pure.
 *
 * Strokes that go on from each other are followed around. They are a frame if they are in the way in
 * almost every direction, seen from the middle, and stay away from the middle themselves.
 */
import {
  distance,
  distanceToSegment,
  inflateRect,
  rectBottom,
  rectCenter,
  rectFromPoints,
  rectRight,
  rectsIntersect,
  rectUnion,
  type ElementId,
  type Point,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';

export interface Frame extends Rect {
  elementIds: ElementId[];
  /** Its corners, from the middle of the strokes. Gaps are closed. */
  outline: Point[];
}

/* All lengths are in heights of a capital letter, as the user writes them. */

/** Shorter strokes are letters, or fill a gap. */
const MIN_PIECE = 2;
const MIN_SIZE = { width: 4, height: 2.5 };
/** Frames that are drawn well are found first, so that loose ones do not mix them up. */
const NARROW_GAP = 1;
/** The widest gap between two strokes of a loose frame, also as a share of the longer one. */
const WIDE_GAP = 5;
const WIDE_GAP_SHARE = 0.3;
/** Strokes that are closer than this meet. */
const TOUCHING = 0.5;

/** Directions from the middle to each of the four sides. */
const DIRECTIONS = 24;
/** How many of them the outline has to cross: on every side, and altogether. */
const MIN_SIDE_COVERAGE = 0.6;
const MIN_COVERAGE = 0.8;
/** How close to the middle the outline may come, where 1 is the way to the edge. */
const MIN_RADIUS = 0.3;

interface Trace {
  stroke: StrokeElement;
  points: Point[];
}

type MaxGap = (a: Trace, b: Trace) => number;

/** `letter` is the height of a capital. Only what the user has drawn is a frame. */
export function findFrames(strokes: readonly StrokeElement[], letter: number): Frame[] {
  const drawn = strokes.filter(({ author, groupId }) => author === 'user' && !groupId);
  let pieces = drawn
    .filter((stroke) => longestSide(stroke) >= MIN_PIECE * letter)
    .map((stroke): Trace => ({ stroke, points: pointsOf(stroke) }));
  const frames: Frame[] = [];
  const wideGap: MaxGap = (a, b) => {
    const longer = Math.max(longestSide(a.stroke), longestSide(b.stroke));
    return Math.min(WIDE_GAP * letter, Math.max(NARROW_GAP * letter, WIDE_GAP_SHARE * longer));
  };
  for (const maxGap of [() => NARROW_GAP * letter, wideGap]) {
    for (const chain of findChains(pieces, maxGap)) {
      const frame = asFrame(chain, drawn, letter);
      if (!frame) continue;
      frames.push(frame);
      pieces = pieces.filter(({ stroke }) => !frame.elementIds.includes(stroke.id));
    }
  }
  return frames;
}

/* ----------------------------------- Strokes that go on from each other ------------------------- */

/** Groups of strokes that have another one, or their own beginning, near both of their ends. */
function findChains(traces: readonly Trace[], maxGap: MaxGap): Trace[][] {
  const neighbors = new Map(
    traces.map((trace) => {
      const near = endsOf(trace).map((end) =>
        traces.filter((other) => other !== trace && isNear(end, other, maxGap(trace, other))),
      );
      return [trace, near] as const;
    }),
  );
  const isClosed = (trace: Trace) => {
    const [first, last] = endsOf(trace);
    return !!first && !!last && distance(first, last) <= maxGap(trace, trace);
  };
  // Without its last neighbor, a stroke leads nowhere either.
  let linked = new Set(traces);
  for (let before = Infinity; linked.size < before;) {
    before = linked.size;
    const current = linked;
    linked = new Set(
      [...current].filter(
        (trace) =>
          isClosed(trace) ||
          neighbors.get(trace)?.every((near) => near.some((other) => current.has(other))),
      ),
    );
  }

  // A stroke can end in the middle of another one, which then leads to it as well.
  const joined = new Map([...linked].map((trace) => [trace, new Set<Trace>()] as const));
  for (const [trace, others] of joined) {
    for (const other of neighbors.get(trace)?.flat() ?? []) {
      if (!linked.has(other)) continue;
      others.add(other);
      joined.get(other)?.add(trace);
    }
  }
  const chains: Trace[][] = [];
  const visited = new Set<Trace>();
  for (const start of linked) {
    if (visited.has(start)) continue;
    visited.add(start);
    const chain = [start];
    for (const trace of chain) {
      for (const other of joined.get(trace) ?? []) {
        if (visited.has(other)) continue;
        visited.add(other);
        chain.push(other);
      }
    }
    chains.push(chain);
  }
  return chains;
}

function isNear(point: Point, { stroke, points }: Trace, reach: number): boolean {
  // Most strokes are far away, and there can be thousands of them.
  if (point.x < stroke.x - reach || point.x > rectRight(stroke) + reach) return false;
  if (point.y < stroke.y - reach || point.y > rectBottom(stroke) + reach) return false;
  return distance(point, nearestOn(points, point)) <= reach;
}

/* ------------------------------------------ The outline ----------------------------------------- */

function asFrame(chain: readonly Trace[], drawn: readonly StrokeElement[], letter: number) {
  // Writing in a frame can be linked to it. Seen from outside, only the outline is left.
  const first = lookAround(chain);
  const { sides, outline } = lookAround(first.outer);
  const bounds = rectUnion(sides.map(({ stroke }) => stroke));
  if (!bounds || bounds.width < MIN_SIZE.width * letter || bounds.height < MIN_SIZE.height * letter)
    return null;
  if (!isAround(outline) || sides.some((side) => !staysAway(side, bounds))) return null;
  // A table or a sketch has lines from one side to another. Nobody writes across them.
  const inner = chain.filter((trace) => !sides.includes(trace));
  const isTied = (end: Point) => sides.some((side) => isNear(end, side, TOUCHING * letter));
  if (inner.some((trace) => endsOf(trace).every(isTied))) return null;

  const gaps = gapsBetween(sides, letter);
  const others = drawn.filter(({ id }) => sides.every(({ stroke }) => stroke.id !== id));
  const inGaps = others.filter((stroke) => gaps.some((gap) => rectsIntersect(stroke, gap)));
  // The edges of a drawn graph go around as well, but there are nodes between them.
  if (inGaps.some(({ width, height }) => Math.min(width, height) > TOUCHING * letter)) return null;
  return {
    ...bounds,
    elementIds: [...sides.map(({ stroke }) => stroke), ...inGaps].map(({ id }) => id),
    outline: outline.flat().filter((point) => point !== null),
  } satisfies Frame;
}

/**
 * Looks from the middle in all directions. `outer` are the strokes that are farthest away in one of
 * them, and `outline` where that is, for each side. Null stands for a gap.
 */
function lookAround(sides: readonly Trace[]) {
  const bounds = rectUnion(sides.map(({ stroke }) => stroke)) ?? {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };
  const middle = rectCenter(bounds);
  const outer = new Set<Trace>();
  const outline = edgePoints(bounds).map((side) =>
    side.map((target): Point | null => {
      let farthest = 0;
      let hit: Trace | null = null;
      for (const trace of sides) {
        const share = farthestCrossing(middle, target, trace.points);
        if (share <= farthest) continue;
        farthest = share;
        hit = trace;
      }
      if (!hit) return null;
      outer.add(hit);
      return {
        x: middle.x + (target.x - middle.x) * farthest,
        y: middle.y + (target.y - middle.y) * farthest,
      };
    }),
  );
  return { sides, outer: [...outer], outline };
}

/** Points on the four sides of a rect, clockwise. */
function edgePoints(rect: Rect): Point[][] {
  const [left, top, right, bottom] = [rect.x, rect.y, rectRight(rect), rectBottom(rect)];
  const corners: Point[] = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  return corners.map((from, index) => {
    const to = corners[(index + 1) % corners.length] ?? from;
    return Array.from({ length: DIRECTIONS }, (_, step) => {
      const share = (step + 0.5) / DIRECTIONS;
      return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
    });
  });
}

/** Where a line of sight crosses a stroke for the last time, as a share of the way. 0 for never. */
function farthestCrossing(from: Point, to: Point, points: readonly Point[]): number {
  const sight = { x: to.x - from.x, y: to.y - from.y };
  let farthest = 0;
  for (let index = 1; index < points.length; index += 1) {
    // In range by the loop condition.
    const [a, b] = [points[index - 1]!, points[index]!];
    const piece = { x: b.x - a.x, y: b.y - a.y };
    const slant = sight.x * piece.y - sight.y * piece.x;
    if (slant === 0) continue;
    const start = { x: a.x - from.x, y: a.y - from.y };
    const alongPiece = (start.x * sight.y - start.y * sight.x) / slant;
    if (alongPiece < 0 || alongPiece > 1) continue;
    farthest = Math.max(farthest, (start.x * piece.y - start.y * piece.x) / slant);
  }
  return farthest;
}

function isAround(outline: ReadonlyArray<ReadonlyArray<Point | null>>): boolean {
  const coverage = outline.map((side) => side.filter(Boolean).length / DIRECTIONS);
  const average = coverage.reduce((sum, share) => sum + share, 0) / coverage.length;
  return average >= MIN_COVERAGE && coverage.every((share) => share >= MIN_SIDE_COVERAGE);
}

function staysAway({ points }: Trace, bounds: Rect): boolean {
  const middle = rectCenter(bounds);
  return points.every(({ x, y }) => {
    const across = Math.abs(x - middle.x) / (bounds.width / 2);
    const down = Math.abs(y - middle.y) / (bounds.height / 2);
    return Math.max(across, down) >= MIN_RADIUS;
  });
}

/** The places where one stroke ends and the next one has not begun yet. */
function gapsBetween(sides: readonly Trace[], letter: number): Rect[] {
  return sides.flatMap((side) =>
    endsOf(side).flatMap((end, index) => {
      const others = sides.filter((other) => other !== side).map(({ points }) => points);
      const otherEnd = endsOf(side)[1 - index];
      const candidates = [...others.map((points) => nearestOn(points, end)), otherEnd ?? end];
      const next = candidates.reduce((a, b) => (distance(end, b) < distance(end, a) ? b : a));
      if (distance(end, next) <= TOUCHING * letter) return [];
      return [inflateRect(rectFromPoints(end, next), (TOUCHING * letter) / 2)];
    }),
  );
}

/* -------------------------------------------- Helpers ------------------------------------------- */

function endsOf({ points }: Trace): Point[] {
  return [points[0], points.at(-1)].filter((point) => point !== undefined);
}

function nearestOn(points: readonly Point[], point: Point): Point {
  let nearest = points[0] ?? point;
  let shortest = distance(point, nearest);
  for (let index = 1; index < points.length; index += 1) {
    // In range by the loop condition.
    const [a, b] = [points[index - 1]!, points[index]!];
    const reach = distanceToSegment(point, a, b);
    if (reach >= shortest) continue;
    shortest = reach;
    const along = Math.sqrt(Math.max(0, distance(point, a) ** 2 - reach ** 2));
    const share = Math.min(1, along / (distance(a, b) || 1));
    nearest = { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
  }
  return nearest;
}

function pointsOf({ x, y, points }: StrokeElement): Point[] {
  const result: Point[] = [];
  for (let index = 0; index + 2 < points.length; index += 3) {
    // In range by the loop condition.
    result.push({ x: x + points[index]!, y: y + points[index + 1]! });
  }
  return result;
}

function longestSide({ width, height }: Rect): number {
  return Math.max(width, height);
}
