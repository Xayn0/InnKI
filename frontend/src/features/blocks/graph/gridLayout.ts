import type { GraphLayout, LayoutInput } from './types';

const GAP = 52;

/** Rows of equal length, in node order. */
export const gridLayout: GraphLayout = (input) => {
  const columns = countColumns(input);
  const columnWidth = Math.max(...input.nodes.map((node) => node.width)) + GAP;
  const rowHeight = Math.max(...input.nodes.map((node) => node.height)) + GAP;
  return input.nodes.map((_, index) => ({
    x: (index % columns) * columnWidth,
    y: Math.floor(index / columns) * rowHeight,
  }));
};

/**
 * Grid graphs list their nodes row by row, so an edge to the node below skips exactly one row of
 * ids: the most frequent skip is the number of columns. Other graphs get a square.
 */
function countColumns({ nodes, links }: LayoutInput): number {
  const frequency = new Map<number, number>();
  for (const { from, to } of links) {
    const skip = Math.abs(from - to);
    if (skip > 1) frequency.set(skip, (frequency.get(skip) ?? 0) + 1);
  }
  const [best] = [...frequency].toSorted((a, b) => b[1] - a[1] || a[0] - b[0]);
  return best && best[1] > 1 ? best[0] : Math.ceil(Math.sqrt(nodes.length));
}
