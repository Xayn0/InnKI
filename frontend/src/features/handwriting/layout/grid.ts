/** Arranges boxes in rows and columns, for matrices as well as for tables. */
import type { Hand } from '../pen/Hand';
import { looseLine } from '../pen/shapes';
import { combine, lineArt, type Box, type Placed } from './box';

export type Alignment = 'left' | 'center' | 'right';

export interface GridLayout {
  rowGap: number;
  align(column: number): Alignment;
  /** The space before a column. */
  gap(column: number): number;
  hasLineBefore: { column(index: number): boolean; row(index: number): boolean };
}

const SHARE_BEFORE: Record<Alignment, number> = { left: 0, center: 0.5, right: 1 };

/** The baseline of the result is that of the first row. `size` is the height of a capital. */
export function arrangeGrid(
  rows: readonly Box[][],
  layout: GridLayout,
  size: number,
  hand: Hand,
): Box {
  const columnCount = Math.max(0, ...rows.map((row) => row.length));
  const columns = Array.from({ length: columnCount }, (_, index) => index);
  const widths = columns.map((column) =>
    Math.max(0, ...rows.map((row) => row[column]?.width ?? 0)),
  );
  const starts: number[] = [];
  let width = 0;
  for (const column of columns) {
    if (column > 0) width += layout.gap(column);
    starts.push(width);
    width += widths[column] ?? 0;
  }

  const parts: Placed[] = [];
  const rowLines: number[] = [];
  let top = 0;
  let y = 0;
  rows.forEach((row, index) => {
    const ascent = Math.max(0.9 * size, ...row.map((cell) => cell.ascent));
    if (index === 0) top = -ascent;
    else {
      if (layout.hasLineBefore.row(index)) rowLines.push(y + layout.rowGap / 2);
      y += layout.rowGap + ascent;
    }
    row.forEach((box, column) => {
      const free = (widths[column] ?? 0) - box.width;
      const x = (starts[column] ?? 0) + free * SHARE_BEFORE[layout.align(column)];
      parts.push({ box, x: x + hand.vary(0.05 * size), y: y + hand.vary(0.03 * size) });
    });
    y += Math.max(0.05 * size, ...row.map((cell) => cell.descent));
  });

  // Nobody starts and ends their lines exactly at the edge.
  const loose = () => hand.vary(0.15 * size);
  const lines = [
    ...rowLines.map((at) =>
      looseLine({ x: loose(), y: at + loose() / 3 }, { x: width + loose(), y: at }, size, hand),
    ),
    ...columns.filter(layout.hasLineBefore.column).map((column) => {
      const x = (starts[column] ?? 0) - layout.gap(column) / 2;
      return looseLine({ x: x + loose() / 3, y: top + loose() }, { x, y: y + loose() }, size, hand);
    }),
  ];
  parts.push(lineArt(lines));
  return combine(parts, width);
}
