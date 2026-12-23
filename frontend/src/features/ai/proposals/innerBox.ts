/**
 * Finds the empty interior of a hand-drawn box, rectangle, circle, or blank area on the canvas.
 *
 * Uses two-pass segment-clipped largest-gap detection so slanted borders (such as a hand-drawn
 * rectangle whose bottom slopes downward) and tall or wide header text merged into the same region
 * are cleared cleanly. Falls back to a simple inset when there are no enclosing walls.
 */
import {
  clusterStrokes,
  inflateRect,
  rectArea,
  rectBottom,
  rectCenter,
  rectContainsPoint,
  rectContainsRect,
  rectRight,
  rectsIntersect,
  type ElementId,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';

type Span = [start: number, end: number];

/** Returns the safe interior rectangle inside `container` for placing content. */
export function innerBoxOf(container: Rect, scene: SceneData): Rect {
  if (container.width <= 0 || container.height <= 0) return container;
  const strokes = Object.values(scene.elements).filter(
    (element): element is StrokeElement =>
      element.type === 'stroke' && rectsIntersect(element, container),
  );

  const containerRight = container.x + container.width;
  const containerBottom = container.y + container.height;

  // Pass 1: find the widest vertical gap between horizontal segments in the middle band.
  const xMin = container.x + container.width * 0.2;
  const xMax = container.x + container.width * 0.8;
  const ySpans: Span[] = [];
  for (const stroke of strokes) {
    visitSegments(stroke, (px0, py0, px1, py1) => {
      if (Math.abs(py1 - py0) > Math.abs(px1 - px0) * 2) return;
      const span = clipSegmentSpan(px0, py0, px1, py1, xMin, xMax, stroke.size);
      if (span) ySpans.push(span);
    });
  }
  const [top, bottom] = largestGap(container.y, containerBottom, ySpans);

  // Pass 2: find the widest horizontal gap within that vertical span.
  let left = container.x;
  let right = containerRight;
  const innerH = bottom - top;
  if (innerH > 0) {
    const yMin = top + innerH * 0.15;
    const yMax = bottom - innerH * 0.15;
    const xSpans: Span[] = [];
    for (const stroke of strokes) {
      visitSegments(stroke, (px0, py0, px1, py1) => {
        if (Math.abs(px1 - px0) > Math.abs(py1 - py0) * 2) return;
        const span = clipSegmentSpan(py0, px0, py1, px1, yMin, yMax, stroke.size);
        if (span) xSpans.push(span);
      });
    }
    [left, right] = largestGap(container.x, containerRight, xSpans);
  }

  const tightW = right - left;
  const tightH = bottom - top;
  if (
    tightW >= Math.min(container.width * 0.3, 80) &&
    tightH >= Math.min(container.height * 0.22, 40)
  ) {
    const margin = clamp(Math.min(tightW, tightH) * 0.06, 8, 20);
    if (tightW - 2 * margin >= 32 && tightH - 2 * margin >= 24) {
      return {
        x: left + margin,
        y: top + margin,
        width: tightW - 2 * margin,
        height: tightH - 2 * margin,
      };
    }
  }

  const pad = Math.min(
    clamp(Math.min(container.width, container.height) * 0.08, 6, 20),
    container.width * 0.25,
    container.height * 0.25,
  );
  return {
    x: container.x + pad,
    y: container.y + pad,
    width: Math.max(1, container.width - 2 * pad),
    height: Math.max(1, container.height - 2 * pad),
  };
}

/** Visits consecutive stroke segments in world coordinates, treating a single point as a dot. */
function visitSegments(
  stroke: StrokeElement,
  visit: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  const { points, x, y } = stroke;
  if (points.length < 3) return;
  if (points.length < 6) {
    const px = x + points[0]!;
    const py = y + points[1]!;
    visit(px, py, px, py);
    return;
  }
  for (let i = 0; i + 4 < points.length; i += 3) {
    visit(x + points[i]!, y + points[i + 1]!, x + points[i + 3]!, y + points[i + 4]!);
  }
}

/**
 * Clips the segment `(a0, b0) -> (a1, b1)` to `a in [aMin, aMax]` and returns its padded `b` span,
 * or null if the segment lies completely outside `[aMin, aMax]`.
 */
function clipSegmentSpan(
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  aMin: number,
  aMax: number,
  pad: number,
): Span | null {
  const da = a1 - a0;
  let t0 = 0;
  let t1 = 1;
  if (Math.abs(da) < 1e-6) {
    if (a0 < aMin || a0 > aMax) return null;
  } else {
    const ta = (aMin - a0) / da;
    const tb = (aMax - a0) / da;
    t0 = Math.max(0, Math.min(ta, tb));
    t1 = Math.min(1, Math.max(ta, tb));
    if (t0 > t1) return null;
  }
  const db = b1 - b0;
  const v0 = b0 + db * t0;
  const v1 = b0 + db * t1;
  return [Math.min(v0, v1) - pad, Math.max(v0, v1) + pad];
}

/** Returns the widest uncovered interval inside `[rangeStart, rangeEnd]`. */
function largestGap(rangeStart: number, rangeEnd: number, spans: readonly Span[]): Span {
  if (spans.length === 0) return [rangeStart, rangeEnd];
  const clamped = spans
    .map(([start, end]): Span => [Math.max(rangeStart, start), Math.min(rangeEnd, end)])
    .filter(([start, end]) => start <= end)
    .toSorted((a, b) => a[0] - b[0]);

  let cursor = rangeStart;
  let best: Span = [rangeStart, rangeStart];
  for (const [start, end] of clamped) {
    if (start > cursor && start - cursor > best[1] - best[0]) best = [cursor, start];
    if (end > cursor) cursor = end;
  }
  if (rangeEnd > cursor && rangeEnd - cursor > best[1] - best[0]) best = [cursor, rangeEnd];
  return best;
}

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
  if (candidates.length === 0) return null;

  const container = candidates.toSorted((a, b) => rectArea(a) - rectArea(b))[0]!;
  const withoutReplaced: SceneData = {
    ...scene,
    elements: Object.fromEntries(
      Object.entries(scene.elements).filter(([id]) => !excluded.has(id)),
    ),
    order: scene.order.filter((id) => !excluded.has(id)),
  };
  const inner = innerBoxOf(container, withoutReplaced);
  return rectContainsPoint(inner, rectCenter(area)) ? inner : null;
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
