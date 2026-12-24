/**
 * Finds the empty interior of a hand-drawn box, rectangle, circle, or blank area on the canvas.
 *
 * Rasterizes stroke segments onto a resolution-independent grid inside `container` and finds the
 * largest axis-aligned empty rectangle via the O(N^2) histogram algorithm, preferring rectangles
 * bounded by ink on all four (or three) sides. Because every cell within a stroke's half-width is
 * marked occupied, the returned interior is guaranteed clear of slanted, curved, and multi-stroke
 * borders and headings written inside, at any zoom level.
 */
import {
  clusterStrokes,
  distance,
  inflateRect,
  rectArea,
  rectBottom,
  rectCenter,
  rectContainsRect,
  rectDistance,
  rectFromPoints,
  rectRight,
  rectsIntersect,
  segmentDistance,
  type ElementId,
  type Point,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';

/** Grid resolution per axis: scale-invariant across zooms and fast (< 0.5 ms). */
const GRID = 80;
/** Comfortable breathing margin inside the clear interior, as a share of its shorter side. */
const MARGIN_SHARE = 0.06;
/** Minimum dimensions of a walled interior relative to `container` so tiny letter loops lose. */
const MIN_INTERIOR_AREA_SHARE = 0.04;
const MIN_INTERIOR_WIDTH_SHARE = 0.15;
const MIN_INTERIOR_HEIGHT_SHARE = 0.12;
/**
 * The corner that a slanted or round border leaves beside the interior is at most this deep, as a share
 * of the interior's shorter side. A gap in the next line of a paragraph is relatively farther away.
 */
const MAX_EDGE_SHARE = 0.15;

interface GridAnalysis {
  best4: Rect | null;
  best3: Rect | null;
  bestAny: Rect | null;
}

/** Returns the safe interior rectangle inside `container` for placing content. */
export function innerBoxOf(
  container: Rect,
  scene: SceneData,
  exceptIds: readonly ElementId[] = [],
): Rect {
  if (container.width <= 0 || container.height <= 0) return container;
  const strokes = strokesIn(container, scene, exceptIds);
  if (strokes.length === 0) return insetRect(container);

  const analysis = analyzeGrid(container, strokes);
  const raw = pickInterior(container, analysis);
  return raw ? insetRect(raw) : insetRect(container);
}

/**
 * Returns the safe interior of the walled space inside `container` that `point` lies in, or null if
 * there is none. Beside a slanted or round border, the point itself can be outside that rectangle.
 */
export function innerBoxAround(
  container: Rect,
  point: Point,
  scene: SceneData,
  exceptIds: readonly ElementId[] = [],
): Rect | null {
  if (container.width <= 0 || container.height <= 0) return null;
  const strokes = strokesIn(container, scene, exceptIds);
  if (strokes.length === 0) return null;

  const analysis = analyzeGrid(container, strokes, point);
  const raw = pickWalled(container, analysis);
  return raw ? insetRect(raw) : null;
}

/** True when `container` has strokes enclosing an interior on at least three sides. */
export function hasWalledInterior(
  container: Rect,
  scene: SceneData,
  exceptIds: readonly ElementId[] = [],
): boolean {
  if (container.width <= 0 || container.height <= 0) return false;
  const strokes = strokesIn(container, scene, exceptIds);
  if (strokes.length === 0) return false;
  return pickWalled(container, analyzeGrid(container, strokes)) !== null;
}

function strokesIn(
  container: Rect,
  scene: SceneData,
  exceptIds: readonly ElementId[],
): StrokeElement[] {
  const excluded = exceptIds.length > 0 ? new Set(exceptIds) : null;
  return Object.values(scene.elements).filter(
    (element): element is StrokeElement =>
      element.type === 'stroke' &&
      !(excluded?.has(element.id) ?? false) &&
      rectsIntersect(element, container),
  );
}

function insetRect(box: Rect): Rect {
  const pad = Math.min(
    Math.min(box.width, box.height) * MARGIN_SHARE,
    box.width * 0.25,
    box.height * 0.25,
  );
  return {
    x: box.x + pad,
    y: box.y + pad,
    width: Math.max(1, box.width - 2 * pad),
    height: Math.max(1, box.height - 2 * pad),
  };
}

function meetsMinimum(candidate: Rect | null, container: Rect): candidate is Rect {
  if (!candidate) return false;
  return (
    rectArea(candidate) >= rectArea(container) * MIN_INTERIOR_AREA_SHARE &&
    candidate.width >= container.width * MIN_INTERIOR_WIDTH_SHARE &&
    candidate.height >= container.height * MIN_INTERIOR_HEIGHT_SHARE
  );
}

function pickWalled(container: Rect, { best4, best3 }: GridAnalysis): Rect | null {
  if (meetsMinimum(best4, container)) return best4;
  if (meetsMinimum(best3, container)) return best3;
  return null;
}

function pickInterior(container: Rect, analysis: GridAnalysis): Rect | null {
  return (
    pickWalled(container, analysis) ??
    (meetsMinimum(analysis.bestAny, container) ? analysis.bestAny : null)
  );
}

/* ------------------------------------ Grid & maximal rect ------------------------------------- */

function analyzeGrid(
  container: Rect,
  strokes: readonly StrokeElement[],
  around?: Point,
): GridAnalysis {
  const cellW = container.width / GRID;
  const cellH = container.height / GRID;
  const occupied = rasterizeStrokes(container, strokes, cellW, cellH);

  // Prefix sums along rows and columns allow O(1) wall checks on all four sides of any candidate.
  const rowPrefix = new Int32Array(GRID * (GRID + 1));
  const colPrefix = new Int32Array(GRID * (GRID + 1));
  for (let r = 0; r < GRID; r += 1) {
    let rowSum = 0;
    for (let c = 0; c < GRID; c += 1) {
      rowSum += occupied[r * GRID + c] ?? 0;
      rowPrefix[r * (GRID + 1) + c + 1] = rowSum;
    }
  }
  for (let c = 0; c < GRID; c += 1) {
    let colSum = 0;
    for (let r = 0; r < GRID; r += 1) {
      colSum += occupied[r * GRID + c] ?? 0;
      colPrefix[c * (GRID + 1) + r + 1] = colSum;
    }
  }
  const hasRowWall = (r: number, c0: number, c1: number) =>
    r >= 0 &&
    r < GRID &&
    (rowPrefix[r * (GRID + 1) + c1 + 1] ?? 0) - (rowPrefix[r * (GRID + 1) + c0] ?? 0) > 0;
  const hasColWall = (c: number, r0: number, r1: number) =>
    c >= 0 &&
    c < GRID &&
    (colPrefix[c * (GRID + 1) + r1 + 1] ?? 0) - (colPrefix[c * (GRID + 1) + r0] ?? 0) > 0;

  let best4: Rect | null = null;
  let best3: Rect | null = null;
  let bestAny: Rect | null = null;
  const heights = new Int32Array(GRID);
  const stack: number[] = [];

  const consider = (c0: number, r0: number, c1: number, r1: number) => {
    const candidate: Rect = {
      x: container.x + c0 * cellW,
      y: container.y + r0 * cellH,
      width: (c1 - c0 + 1) * cellW,
      height: (r1 - r0 + 1) * cellH,
    };
    if (around && !isInOrBeside(candidate, around, strokes)) return;
    const area = rectArea(candidate);
    if (!bestAny || area > rectArea(bestAny)) bestAny = candidate;
    const walls =
      Number(hasRowWall(r0 - 1, c0, c1)) +
      Number(hasRowWall(r1 + 1, c0, c1)) +
      Number(hasColWall(c0 - 1, r0, r1)) +
      Number(hasColWall(c1 + 1, r0, r1));
    if (walls === 4 && (!best4 || area > rectArea(best4))) best4 = candidate;
    else if (walls === 3 && (!best3 || area > rectArea(best3))) best3 = candidate;
  };

  for (let r = 0; r < GRID; r += 1) {
    for (let c = 0; c < GRID; c += 1) {
      heights[c] = (occupied[r * GRID + c] ?? 0) === 0 ? (heights[c] ?? 0) + 1 : 0;
    }
    stack.length = 0;
    for (let c = 0; c <= GRID; c += 1) {
      const nextH = c < GRID ? (heights[c] ?? 0) : 0;
      while (stack.length > 0) {
        const topIndex = stack[stack.length - 1];
        if (topIndex === undefined) break;
        const h = heights[topIndex] ?? 0;
        if (nextH >= h) break;
        stack.pop();
        if (h === 0) continue;
        const prev = stack[stack.length - 1];
        const left = prev === undefined ? 0 : prev + 1;
        consider(left, r - h + 1, c - 1, r);
      }
      stack.push(c);
    }
  }

  return { best4, best3, bestAny };
}

/** Whether `point` is in `box`, or right beside it without a stroke in between. */
function isInOrBeside(box: Rect, point: Point, strokes: readonly StrokeElement[]): boolean {
  const nearest: Point = {
    x: clamp(point.x, box.x, rectRight(box)),
    y: clamp(point.y, box.y, rectBottom(box)),
  };
  const reach = distance(point, nearest);
  if (reach === 0) return true;
  if (reach > Math.min(box.width, box.height) * MAX_EDGE_SHARE) return false;
  const way = rectFromPoints(point, nearest);
  let isInkBetween = false;
  for (const stroke of strokes) {
    if (rectDistance(stroke, way) > 0) continue;
    visitSegments(stroke, (x0, y0, x1, y1) => {
      isInkBetween ||= segmentDistance(point, nearest, { x: x0, y: y0 }, { x: x1, y: y1 }) === 0;
    });
  }
  return !isInkBetween;
}

function rasterizeStrokes(
  container: Rect,
  strokes: readonly StrokeElement[],
  cellW: number,
  cellH: number,
): Uint8Array {
  const occupied = new Uint8Array(GRID * GRID);
  for (const stroke of strokes) {
    const radius = Math.max(stroke.size * 0.6, 0.5);
    visitSegments(stroke, (x0, y0, x1, y1) => {
      const minX = Math.min(x0, x1) - radius;
      const maxX = Math.max(x0, x1) + radius;
      const minY = Math.min(y0, y1) - radius;
      const maxY = Math.max(y0, y1) + radius;
      const cMin = clamp(Math.floor((minX - container.x) / cellW), 0, GRID - 1);
      const cMax = clamp(Math.floor((maxX - container.x) / cellW), 0, GRID - 1);
      const rMin = clamp(Math.floor((minY - container.y) / cellH), 0, GRID - 1);
      const rMax = clamp(Math.floor((maxY - container.y) / cellH), 0, GRID - 1);
      for (let r = rMin; r <= rMax; r += 1) {
        const cy0 = container.y + r * cellH - radius;
        const cy1 = container.y + (r + 1) * cellH + radius;
        for (let c = cMin; c <= cMax; c += 1) {
          if (occupied[r * GRID + c] === 1) continue;
          const cx0 = container.x + c * cellW - radius;
          const cx1 = container.x + (c + 1) * cellW + radius;
          if (segmentIntersectsBox(x0, y0, x1, y1, cx0, cy0, cx1, cy1)) {
            occupied[r * GRID + c] = 1;
          }
        }
      }
    });
  }
  return occupied;
}

/** Liang-Barsky segment-vs-AABB intersection test (handles zero-length dot segments too). */
function segmentIntersectsBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x0 - minX) && clip(dx, maxX - x0) && clip(-dy, y0 - minY) && clip(dy, maxY - y0);
}

/** Visits consecutive stroke segments in world coordinates, treating a single point as a dot. */
function visitSegments(
  stroke: StrokeElement,
  visit: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  const { points, x, y } = stroke;
  const p0x = points[0];
  const p0y = points[1];
  if (p0x === undefined || p0y === undefined) return;
  if (points.length < 6) {
    visit(x + p0x, y + p0y, x + p0x, y + p0y);
    return;
  }
  for (let i = 0; i + 4 < points.length; i += 3) {
    const ax = points[i];
    const ay = points[i + 1];
    const bx = points[i + 3];
    const by = points[i + 4];
    if (ax === undefined || ay === undefined || bx === undefined || by === undefined) continue;
    visit(x + ax, y + ay, x + bx, y + by);
  }
}

/* ----------------------------------- Enclosing frame lookup ----------------------------------- */

/**
 * Finds the safe interior of the smallest hand-drawn frame enclosing `area`, or null if `area` is
 * not surrounded on all four sides (e.g. a line in an open paragraph).
 */
export function enclosingInterior(
  area: Rect,
  exceptIds: readonly ElementId[],
  scene: SceneData,
): Rect | null {
  const excluded = new Set(exceptIds);
  const innerLimit = inflateRect(area, 4);
  const outerStrokes = Object.values(scene.elements).filter(
    (element): element is StrokeElement =>
      element.type === 'stroke' &&
      !excluded.has(element.id) &&
      !rectContainsRect(innerLimit, element),
  );
  if (outerStrokes.length === 0) return null;

  const strictlySurrounds = (bounds: Rect) =>
    bounds.x < area.x &&
    rectRight(bounds) > rectRight(area) &&
    bounds.y < area.y &&
    rectBottom(bounds) > rectBottom(area);

  const candidates: Rect[] = [];
  for (const stroke of outerStrokes) {
    if (strictlySurrounds(stroke)) candidates.push(stroke);
  }
  const byId = new Map(outerStrokes.map((stroke) => [stroke.id, stroke]));
  for (const cluster of clusterStrokes(outerStrokes)) {
    if (!strictlySurrounds(cluster.bounds)) continue;
    const members = cluster.elementIds.flatMap((id) => byId.get(id) ?? []);
    if (surroundsAllSides(area, cluster.bounds, members)) candidates.push(cluster.bounds);
  }
  const [container] = candidates.toSorted((a, b) => rectArea(a) - rectArea(b));
  if (!container) return null;

  return innerBoxAround(container, rectCenter(area), scene, exceptIds);
}

function surroundsAllSides(area: Rect, bounds: Rect, members: readonly StrokeElement[]): boolean {
  const strips: Rect[] = [
    { x: area.x, y: bounds.y, width: area.width, height: Math.max(1, area.y - bounds.y) },
    {
      x: area.x,
      y: rectBottom(area),
      width: area.width,
      height: Math.max(1, rectBottom(bounds) - rectBottom(area)),
    },
    { x: bounds.x, y: area.y, width: Math.max(1, area.x - bounds.x), height: area.height },
    {
      x: rectRight(area),
      y: area.y,
      width: Math.max(1, rectRight(bounds) - rectRight(area)),
      height: area.height,
    },
  ];
  return strips.every((strip) => members.some((stroke) => rectsIntersect(stroke, strip)));
}
