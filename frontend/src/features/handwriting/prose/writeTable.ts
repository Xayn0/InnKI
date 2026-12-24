/** Tables as people draw them: a line under the header and between the columns, and no frame. */
import type { Box } from '../layout/box';
import { arrangeGrid, type Alignment } from '../layout/grid';
import { writeParagraph } from '../layout/paragraph';
import { joinPieces, type Piece } from '../layout/pieces';
import { writeInline, type Writing } from './writeInline';

/** Relative to the height of a capital. */
const COLUMN_GAP = 1.1;
const ROW_GAP = 0.75;
const NARROWEST_COLUMN = 2.5;

export function writeTable(table: Element, writing: Writing): Box {
  const { size, maxWidth, lineGap, hand } = writing;
  const rows = [...table.querySelectorAll('tr')].map((row) => [...row.children]);
  const pieces = rows.map((cells) => cells.map((cell) => writeInline(cell.childNodes, writing)));
  const widths = columnWidths(pieces, maxWidth, size);
  const boxes = pieces.map((row) =>
    row.map((cell, column) => {
      const box = writeParagraph(
        cell,
        { size, maxWidth: widths[column] ?? maxWidth, lineGap },
        hand,
      );
      // An empty cell still has a baseline.
      return { ...box, ascent: Math.max(box.ascent, size) };
    }),
  );
  const alignments = (rows[0] ?? []).map(alignmentOf);
  return arrangeGrid(
    boxes,
    {
      rowGap: ROW_GAP * size,
      align: (column) => alignments[column] ?? 'left',
      gap: () => COLUMN_GAP * size,
      hasLineBefore: { row: (row) => row === 1, column: (column) => column > 0 },
    },
    size,
    hand,
  );
}

/** The space for each column. If they do not all fit, the widest ones give way. */
function columnWidths(
  rows: ReadonlyArray<ReadonlyArray<readonly Piece[]>>,
  maxWidth: number,
  size: number,
): number[] {
  const count = Math.max(0, ...rows.map((row) => row.length));
  const natural = Array.from({ length: count }, (_, column) =>
    // Joined on one line. A little more, because the line is measured again while breaking it.
    Math.max(0, ...rows.map((row) => joinPieces(row[column] ?? []).width * 1.001)),
  );
  const available = maxWidth - (count - 1) * COLUMN_GAP * size;
  return shareWidth(natural, available, NARROWEST_COLUMN * size);
}

/** Cuts the widest columns down to a common width until the sum fits. */
export function shareWidth(natural: readonly number[], available: number, least: number): number[] {
  const sorted = natural.toSorted((a, b) => a - b);
  let rest = available;
  for (const [index, width] of sorted.entries()) {
    const share = rest / (sorted.length - index);
    // Everything from here on is wider than its share.
    if (width > share) return natural.map((own) => Math.min(own, Math.max(share, least)));
    rest -= width;
  }
  return [...natural];
}

/** From the colons in the Markdown source. */
function alignmentOf(cell: Element): Alignment {
  const align = cell instanceof HTMLElement ? cell.style.textAlign : '';
  return align === 'right' || align === 'center' ? align : 'left';
}
