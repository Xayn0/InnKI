/**
 * Groups strokes into ink regions: the things the AI can point at ("ink-1", "ink-2", ...).
 *
 * Two strokes belong together when the gap between them is small compared to the size of the
 * writing around them. Measuring gaps relative to the local writing size, instead of in fixed
 * units, makes the result the same for tiny and for large handwriting.
 */
import { rectBottom, rectCenter, rectDistance, rectRight, rectUnion } from '../model/geometry';
import type { ElementId, Rect, StrokeElement } from '../model/types';

export interface InkCluster {
  /** "ink-1", "ink-2", ... in reading order (top-to-bottom, then left-to-right). */
  id: string;
  elementIds: ElementId[];
  bounds: Rect;
}

/** Symbols on one line are spaced generously: reach this many symbol sizes sideways... */
const HORIZONTAL_REACH = 1.6;
/** ...but only a fraction of that vertically, so fractions join and separate lines do not. */
const VERTICAL_REACH = 0.6;
/** How many nearby strokes (including itself) define the writing size around a stroke. */
const NEIGHBORHOOD = 7;

/**
 * @param options.gap Fixed merge distance in world units, replacing the size-relative default.
 */
export function clusterStrokes(
  strokes: StrokeElement[],
  options: { gap?: number } = {},
): InkCluster[] {
  const { gap } = options;
  const writingSizes = gap === undefined ? strokes.map((s) => writingSizeAround(s, strokes)) : [];
  const belongTogether = (i: number, j: number, a: Rect, b: Rect) => {
    if (gap !== undefined) return rectDistance(a, b) <= gap;
    const symbol = ((writingSizes[i] ?? 0) + (writingSizes[j] ?? 0)) / 2;
    const dx = Math.max(0, b.x - rectRight(a), a.x - rectRight(b));
    const dy = Math.max(0, b.y - rectBottom(a), a.y - rectBottom(b));
    return Math.hypot(dx / HORIZONTAL_REACH, dy / VERTICAL_REACH) <= symbol;
  };

  const groups = connectedGroups(strokes, belongTogether);
  return inReadingOrder(
    groups.flatMap((members) => {
      const bounds = rectUnion(members);
      return bounds ? [{ elementIds: members.map((member) => member.id), bounds }] : [];
    }),
  ).map((cluster, index) => ({ id: `ink-${index + 1}`, ...cluster }));
}

/**
 * Typical symbol size near a stroke: the median over its closest neighbors. The median ignores
 * the odd ones out, such as the dot of an "i" or a long fraction bar.
 */
function writingSizeAround(stroke: StrokeElement, strokes: readonly StrokeElement[]): number {
  const nearest: Array<{ distance: number; size: number }> = [];
  for (const other of strokes) {
    const distance = other === stroke ? -1 : rectDistance(stroke, other);
    const last = nearest[NEIGHBORHOOD - 1];
    if (last && distance >= last.distance) continue;
    const position = nearest.findIndex((entry) => distance < entry.distance);
    const entry = { distance, size: Math.max(other.width, other.height) };
    nearest.splice(position === -1 ? nearest.length : position, 0, entry);
    nearest.length = Math.min(nearest.length, NEIGHBORHOOD);
  }
  const sizes = nearest.map((entry) => entry.size).toSorted((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 0;
}

/** Connected components: everything reachable through pairs that belong together. */
function connectedGroups<T>(
  items: readonly T[],
  connected: (i: number, j: number, a: T, b: T) => boolean,
): T[][] {
  const unvisited = new Set(items.keys());
  const groups: T[][] = [];
  for (const start of items.keys()) {
    if (!unvisited.delete(start)) continue;
    const group = [start];
    for (const current of group) {
      for (const candidate of unvisited) {
        // Both are valid indices of `items`.
        if (connected(current, candidate, items[current]!, items[candidate]!)) {
          unvisited.delete(candidate);
          group.push(candidate);
        }
      }
    }
    groups.push(group.toSorted((a, b) => a - b).map((index) => items[index]!));
  }
  return groups;
}

/** Rows from top to bottom, and left to right within a row. */
function inReadingOrder<T extends { bounds: Rect }>(clusters: T[]): T[] {
  const rows: Array<{ bounds: Rect; clusters: T[] }> = [];
  for (const cluster of clusters.toSorted((a, b) => a.bounds.y - b.bounds.y)) {
    const row = rows.at(-1);
    if (row && rectCenter(cluster.bounds).y < rectBottom(row.bounds)) row.clusters.push(cluster);
    else rows.push({ bounds: cluster.bounds, clusters: [cluster] });
  }
  return rows.flatMap((row) => row.clusters.toSorted((a, b) => a.bounds.x - b.bounds.x));
}
