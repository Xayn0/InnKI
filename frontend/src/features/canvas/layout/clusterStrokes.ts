/**
 * Groups strokes into clusters: the pieces of handwriting that the AI can point at.
 *
 * Two strokes belong together when the gap between them is small compared to the size of the
 * writing around them. Measuring gaps relative to the local writing size, instead of in fixed
 * units, makes the result the same for tiny and for large handwriting.
 */
import { rectBottom, rectCenter, rectDistance, rectRight, rectUnion } from '../model/geometry';
import type { ElementId, Rect, StrokeElement } from '../model/types';

export interface InkCluster {
  elementIds: ElementId[];
  bounds: Rect;
}

/** Symbols on one line are spaced generously: reach this many symbol sizes sideways... */
const HORIZONTAL_REACH = 1.6;
/** ...but only a fraction of that vertically, so fractions join and separate lines do not. */
const VERTICAL_REACH = 0.6;
/** How many nearby strokes (including itself) define the writing size around a stroke. */
const NEIGHBORHOOD = 7;

/** The clusters in reading order: top to bottom, then left to right. */
export function clusterStrokes(strokes: StrokeElement[]): InkCluster[] {
  const rows = new RowIndex(strokes);
  const symbolSizes = strokes.map((stroke) => writingSizeAround(stroke, rows));
  const largest = symbolSizes.reduce((max, size) => Math.max(max, size), 0);
  const groups = connectedGroups(strokes.length, (i, visit) => {
    // Here and below, all indices are positions in `strokes`.
    const stroke = strokes[i]!;
    const size = symbolSizes[i]!;
    const reach = (VERTICAL_REACH * (size + largest)) / 2;
    rows.visitAround(
      stroke,
      () => reach,
      (other, j) => {
        if (areConnected(stroke, other, (size + symbolSizes[j]!) / 2)) visit(j);
      },
    );
  });

  return inReadingOrder(
    groups.flatMap((members) => {
      const elements = members.map((index) => strokes[index]!);
      const bounds = rectUnion(elements);
      return bounds ? [{ elementIds: elements.map(({ id }) => id), bounds }] : [];
    }),
  );
}

function areConnected(a: Rect, b: Rect, symbolSize: number): boolean {
  const dx = Math.max(0, b.x - rectRight(a), a.x - rectRight(b));
  const dy = Math.max(0, b.y - rectBottom(a), a.y - rectBottom(b));
  return Math.hypot(dx / HORIZONTAL_REACH, dy / VERTICAL_REACH) <= symbolSize;
}

/**
 * Typical symbol size near a stroke: the median over its closest neighbors. The median ignores
 * the odd ones out, such as the dot of an "i" or a long fraction bar.
 */
function writingSizeAround(stroke: StrokeElement, rows: RowIndex): number {
  const nearest: Array<{ distance: number; size: number }> = [];
  const farthest = () => nearest[NEIGHBORHOOD - 1]?.distance ?? Infinity;
  rows.visitAround(stroke, farthest, (other) => {
    const distance = other === stroke ? -1 : rectDistance(stroke, other);
    if (distance >= farthest()) return;
    const position = nearest.findIndex((entry) => distance < entry.distance);
    const entry = { distance, size: Math.max(other.width, other.height) };
    nearest.splice(position === -1 ? nearest.length : position, 0, entry);
    nearest.length = Math.min(nearest.length, NEIGHBORHOOD);
  });
  const sizes = nearest.map((entry) => entry.size).toSorted((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 0;
}

/**
 * Strokes sorted from top to bottom, to look only at those near a given one. Comparing every pair
 * would freeze a tablet for seconds once a document has a few thousand strokes.
 */
class RowIndex {
  /** `lowest` is how far down the strokes up to and including this one reach. */
  private readonly entries: Array<{ stroke: StrokeElement; index: number; lowest: number }>;
  private readonly positions: ReadonlyMap<StrokeElement, number>;

  constructor(strokes: readonly StrokeElement[]) {
    let lowest = -Infinity;
    this.entries = strokes
      .map((stroke, index) => ({ stroke, index }))
      .toSorted((a, b) => a.stroke.y - b.stroke.y)
      .map((entry) => {
        lowest = Math.max(lowest, rectBottom(entry.stroke));
        return { ...entry, lowest };
      });
    this.positions = new Map(this.entries.map(({ stroke }, position) => [stroke, position]));
  }

  /**
   * Visits `stroke` itself and all strokes that are at most `reach()` above or below it, and maybe
   * some more. The reach may shrink in the meantime.
   */
  visitAround(
    stroke: StrokeElement,
    reach: () => number,
    visit: (other: StrokeElement, index: number) => void,
  ): void {
    const start = this.positions.get(stroke) ?? 0;
    for (let position = start; ; position += 1) {
      const entry = this.entries[position];
      if (!entry || entry.stroke.y - rectBottom(stroke) > reach()) break;
      visit(entry.stroke, entry.index);
    }
    for (let position = start - 1; ; position -= 1) {
      const entry = this.entries[position];
      if (!entry || stroke.y - entry.lowest > reach()) break;
      visit(entry.stroke, entry.index);
    }
  }
}

/**
 * Connected components of the numbers below `count`: everything reachable from one to the next.
 * `visitConnected` reports the neighbors of a number.
 */
function connectedGroups(
  count: number,
  visitConnected: (index: number, visit: (neighbor: number) => void) => void,
): number[][] {
  const visited = new Set<number>();
  const groups: number[][] = [];
  for (let start = 0; start < count; start += 1) {
    if (visited.has(start)) continue;
    visited.add(start);
    const group = [start];
    for (const current of group) {
      visitConnected(current, (neighbor) => {
        if (visited.has(neighbor)) return;
        visited.add(neighbor);
        group.push(neighbor);
      });
    }
    groups.push(group.toSorted((a, b) => a - b));
  }
  return groups;
}

/** Rows from top to bottom, and left to right within a row. */
export function inReadingOrder<T extends { bounds: Rect }>(items: readonly T[]): T[] {
  return groupIntoRows(items, ({ bounds }) => bounds).flatMap((row) =>
    row.toSorted((a, b) => a.bounds.x - b.bounds.x),
  );
}

/** Things that are next to each other rather than below each other, such as a line of writing. */
export function groupIntoRows<T>(items: readonly T[], boundsOf: (item: T) => Rect): T[][] {
  const rows: Array<{ bottom: number; items: T[] }> = [];
  for (const item of items.toSorted((a, b) => boundsOf(a).y - boundsOf(b).y)) {
    const bounds = boundsOf(item);
    const row = rows.at(-1);
    if (row && rectCenter(bounds).y < row.bottom) row.items.push(item);
    else rows.push({ bottom: rectBottom(bounds), items: [item] });
  }
  return rows.map((row) => row.items);
}
