import type { ElementId, Rect, StrokeElement } from '@/features/canvas';

export interface DetectedGrid {
  rows: number;
  cols: number;
  colEdges: number[];
  rowEdges: number[];
}

export interface DetectedGridMatch {
  grid: DetectedGrid;
  barStrokeIds: Set<ElementId>;
}

interface LineBar {
  pos: number;
  start: number;
  end: number;
  strokeIds: ElementId[];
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
const CELL_OVERLAP_RATIO = 0.3;

export function detectGrid(
  strokes: readonly StrokeElement[],
  bounds: Rect,
): DetectedGrid | undefined {
  return detectGridDetails(strokes, bounds)?.grid;
}

export function detectGridDetails(
  strokes: readonly StrokeElement[],
  bounds: Rect,
): DetectedGridMatch | undefined {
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
        strokeIds: [stroke.id],
      });
    } else if (isVertical) {
      rawV.push({
        pos: stroke.x + stroke.width / 2,
        start: stroke.y,
        end: stroke.y + stroke.height,
        strokeIds: [stroke.id],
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

  const topOuter = hBars.find((bar) => bar.pos <= topEdge);
  const bottomOuter = [...hBars].reverse().find((bar) => bar.pos >= bottomEdge);
  const leftOuter = vBars.find((bar) => bar.pos <= leftEdge);
  const rightOuter = [...vBars].reverse().find((bar) => bar.pos >= rightEdge);

  const topBound = topOuter?.pos ?? bounds.y;
  const bottomBound = bottomOuter?.pos ?? bounds.y + bounds.height;
  const leftBound = leftOuter?.pos ?? bounds.x;
  const rightBound = rightOuter?.pos ?? bounds.x + bounds.width;

  const rowEdges = [topBound, ...innerH.map((bar) => bar.pos), bottomBound];
  const colEdges = [leftBound, ...innerV.map((bar) => bar.pos), rightBound];

  if (!isRegularSpacing(rowEdges) || !isRegularSpacing(colEdges)) {
    return undefined;
  }

  const barStrokeIds = new Set<ElementId>();
  for (const bar of [
    ...innerH,
    ...innerV,
    ...(topOuter ? [topOuter] : []),
    ...(bottomOuter ? [bottomOuter] : []),
    ...(leftOuter ? [leftOuter] : []),
    ...(rightOuter ? [rightOuter] : []),
  ]) {
    for (const id of bar.strokeIds) barStrokeIds.add(id);
  }

  return {
    grid: { rows, cols, colEdges, rowEdges },
    barStrokeIds,
  };
}

export function gridSpanOfRect(
  rect: Rect,
  grid: DetectedGrid,
): { rows: number[]; cols: number[] } | null {
  const { colEdges, rowEdges } = grid;
  const left = colEdges[0];
  const right = colEdges.at(-1);
  const top = rowEdges[0];
  const bottom = rowEdges.at(-1);
  if (left === undefined || right === undefined || top === undefined || bottom === undefined) {
    return null;
  }
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  if (cx < left || cx > right || cy < top || cy > bottom) return null;

  return {
    rows: overlappedIndices(rect.y, rect.y + rect.height, cy, rowEdges),
    cols: overlappedIndices(rect.x, rect.x + rect.width, cx, colEdges),
  };
}

function overlappedIndices(
  start: number,
  end: number,
  center: number,
  edges: readonly number[],
): number[] {
  let minCell = Infinity;
  for (let i = 0; i + 1 < edges.length; i += 1) {
    minCell = Math.min(minCell, edges[i + 1]! - edges[i]!);
  }
  const indices: number[] = [];
  if (end - start >= CELL_OVERLAP_RATIO * minCell) {
    for (let i = 0; i + 1 < edges.length; i += 1) {
      const a = edges[i]!;
      const b = edges[i + 1]!;
      const overlap = Math.min(end, b) - Math.max(start, a);
      if (overlap >= CELL_OVERLAP_RATIO * (b - a)) indices.push(i);
    }
  }
  if (indices.length > 0) return indices;
  for (let i = 0; i + 1 < edges.length; i += 1) {
    if (center <= edges[i + 1]!) return [i];
  }
  return [Math.max(0, edges.length - 2)];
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
  let allAxisAligned = true;
  const runsH: Array<Omit<LineBar, 'strokeIds'>> = [];
  const runsV: Array<Omit<LineBar, 'strokeIds'>> = [];

  const flush = () => {
    if (axis === 'h') {
      const span = maxX - minX;
      const drift = maxY - minY;
      if (span >= bounds.width * MIN_SPAN_RATIO && drift <= Math.max(20, span * MAX_SEG_DRIFT)) {
        runsH.push({ pos: (minY + maxY) / 2, start: minX, end: maxX });
      }
    } else if (axis === 'v') {
      const span = maxY - minY;
      const drift = maxX - minX;
      if (span >= bounds.height * MIN_SPAN_RATIO && drift <= Math.max(20, span * MAX_SEG_DRIFT)) {
        runsV.push({ pos: (minX + maxX) / 2, start: minY, end: maxY });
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
      allAxisAligned = false;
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

  const strokeIds = allAxisAligned ? [stroke.id] : [];
  for (const run of runsH) rawH.push({ ...run, strokeIds });
  for (const run of runsV) rawV.push({ ...run, strokeIds });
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
    strokeIds: group.flatMap((item) => item.strokeIds),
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
