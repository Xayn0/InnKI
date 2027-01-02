import type { Rect, StrokeElement } from '@/features/canvas';

interface LineBar {
  pos: number;
  start: number;
  end: number;
}

const MIN_GRID_SIDE = 40;
const MIN_SPAN_RATIO = 0.52;
const MAX_ASPECT_DEV = 0.22;
const MIN_BAR_ASPECT = 2.5;
const MAX_SEG_DRIFT = 0.16;
const OUTER_EDGE_SHARE = 0.12;
const MIN_CLUSTER_GAP = 12;
const CLUSTER_GAP_SHARE = 0.08;
const MIN_SPACING_RATIO = 0.42;
const MIN_GRID_DIM = 2;
const MAX_GRID_DIM = 5;

export function detectGrid(
  strokes: readonly StrokeElement[],
  bounds: Rect,
): { rows: number; cols: number } | undefined {
  if (bounds.width < MIN_GRID_SIDE || bounds.height < MIN_GRID_SIDE || strokes.length < 2) {
    return undefined;
  }

  const rawH: LineBar[] = [];
  const rawV: LineBar[] = [];

  for (const stroke of strokes) {
    const isHorizontal =
      stroke.width >= bounds.width * MIN_SPAN_RATIO &&
      stroke.height <= Math.max(bounds.height * MAX_ASPECT_DEV, 24) &&
      stroke.width >= Math.max(stroke.height, 1) * MIN_BAR_ASPECT;
    const isVertical =
      stroke.height >= bounds.height * MIN_SPAN_RATIO &&
      stroke.width <= Math.max(bounds.width * MAX_ASPECT_DEV, 24) &&
      stroke.height >= Math.max(stroke.width, 1) * MIN_BAR_ASPECT;

    if (isHorizontal) {
      rawH.push({
        pos: stroke.y + stroke.height / 2,
        start: stroke.x,
        end: stroke.x + stroke.width,
      });
    } else if (isVertical) {
      rawV.push({
        pos: stroke.x + stroke.width / 2,
        start: stroke.y,
        end: stroke.y + stroke.height,
      });
    } else {
      extractRuns(stroke, bounds, rawH, rawV);
    }
  }

  const hBars = clusterBars(rawH, Math.max(MIN_CLUSTER_GAP, bounds.height * CLUSTER_GAP_SHARE));
  const vBars = clusterBars(rawV, Math.max(MIN_CLUSTER_GAP, bounds.width * CLUSTER_GAP_SHARE));

  const topEdge = bounds.y + bounds.height * OUTER_EDGE_SHARE;
  const bottomEdge = bounds.y + bounds.height * (1 - OUTER_EDGE_SHARE);
  const leftEdge = bounds.x + bounds.width * OUTER_EDGE_SHARE;
  const rightEdge = bounds.x + bounds.width * (1 - OUTER_EDGE_SHARE);

  const innerH = hBars.filter((bar) => bar.pos > topEdge && bar.pos < bottomEdge);
  const innerV = vBars.filter((bar) => bar.pos > leftEdge && bar.pos < rightEdge);

  const rows = innerH.length + 1;
  const cols = innerV.length + 1;
  if (rows < MIN_GRID_DIM || rows > MAX_GRID_DIM || cols < MIN_GRID_DIM || cols > MAX_GRID_DIM) {
    return undefined;
  }

  const hCrossesV = innerH.every((h) =>
    innerV.every((v) => v.pos >= h.start - 12 && v.pos <= h.end + 12),
  );
  const vCrossesH = innerV.every((v) =>
    innerH.every((h) => h.pos >= v.start - 12 && h.pos <= v.end + 12),
  );
  if (!hCrossesV || !vCrossesH) return undefined;

  const topBound = hBars.find((bar) => bar.pos <= topEdge)?.pos ?? bounds.y;
  const bottomBound =
    [...hBars].reverse().find((bar) => bar.pos >= bottomEdge)?.pos ?? bounds.y + bounds.height;
  const leftBound = vBars.find((bar) => bar.pos <= leftEdge)?.pos ?? bounds.x;
  const rightBound =
    [...vBars].reverse().find((bar) => bar.pos >= rightEdge)?.pos ?? bounds.x + bounds.width;

  if (!isRegularSpacing([topBound, ...innerH.map((bar) => bar.pos), bottomBound])) {
    return undefined;
  }
  if (!isRegularSpacing([leftBound, ...innerV.map((bar) => bar.pos), rightBound])) {
    return undefined;
  }

  return { rows, cols };
}

function extractRuns(stroke: StrokeElement, bounds: Rect, rawH: LineBar[], rawV: LineBar[]): void {
  const pts = stroke.points;
  if (pts.length < 6) return;

  type Axis = 'h' | 'v' | null;
  let axis: Axis = null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const flush = () => {
    if (axis === 'h') {
      const span = maxX - minX;
      const drift = maxY - minY;
      if (span >= bounds.width * MIN_SPAN_RATIO && drift <= Math.max(20, span * MAX_SEG_DRIFT)) {
        rawH.push({ pos: (minY + maxY) / 2, start: minX, end: maxX });
      }
    } else if (axis === 'v') {
      const span = maxY - minY;
      const drift = maxX - minX;
      if (span >= bounds.height * MIN_SPAN_RATIO && drift <= Math.max(20, span * MAX_SEG_DRIFT)) {
        rawV.push({ pos: (minX + maxX) / 2, start: minY, end: maxY });
      }
    }
    axis = null;
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;
  };

  for (let i = 0; i + 4 < pts.length; i += 3) {
    const x0 = stroke.x + pts[i]!;
    const y0 = stroke.y + pts[i + 1]!;
    const x1 = stroke.x + pts[i + 3]!;
    const y1 = stroke.y + pts[i + 4]!;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    if (dx < 0.5 && dy < 0.5) continue;
    const segAxis: Axis = dx >= dy * 2 ? 'h' : dy >= dx * 2 ? 'v' : null;
    if (segAxis === null) {
      flush();
      continue;
    }
    if (axis !== null && axis !== segAxis) flush();
    axis = segAxis;
    minX = Math.min(minX, x0, x1);
    maxX = Math.max(maxX, x0, x1);
    minY = Math.min(minY, y0, y1);
    maxY = Math.max(maxY, y0, y1);
  }
  flush();
}

function clusterBars(bars: readonly LineBar[], tolerance: number): LineBar[] {
  if (bars.length === 0) return [];
  const sorted = bars.toSorted((a, b) => a.pos - b.pos);
  const groups: LineBar[][] = [];
  for (const bar of sorted) {
    const last = groups.at(-1);
    if (last && bar.pos - last.at(-1)!.pos <= tolerance) {
      last.push(bar);
    } else {
      groups.push([bar]);
    }
  }
  return groups.map((group) => ({
    pos: group.reduce((sum, item) => sum + item.pos, 0) / group.length,
    start: Math.min(...group.map((item) => item.start)),
    end: Math.max(...group.map((item) => item.end)),
  }));
}

function isRegularSpacing(edges: readonly number[]): boolean {
  const gaps: number[] = [];
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const gap = edges[i + 1]! - edges[i]!;
    if (gap <= 0) return false;
    gaps.push(gap);
  }
  if (gaps.length === 0) return false;
  const min = Math.min(...gaps);
  const max = Math.max(...gaps);
  return max > 0 && min / max >= MIN_SPACING_RATIO;
}
