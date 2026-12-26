import type { Box } from '../layout/box';
import { arrangeGrid, type Alignment } from '../layout/grid';
import { writeParagraph } from '../layout/paragraph';
import { joinPieces, type Piece } from '../layout/pieces';
import { writeInline, type Writing } from './writeInline';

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

function columnWidths(
  rows: ReadonlyArray<ReadonlyArray<readonly Piece[]>>,
  maxWidth: number,
  size: number,
): number[] {
  const count = Math.max(0, ...rows.map((row) => row.length));
  const natural = Array.from({ length: count }, (_, column) =>
    Math.max(0, ...rows.map((row) => joinPieces(row[column] ?? []).width * 1.001)),
  );
  const available = maxWidth - (count - 1) * COLUMN_GAP * size;
  return shareWidth(natural, available, NARROWEST_COLUMN * size);
}

export function shareWidth(natural: readonly number[], available: number, least: number): number[] {
  const sorted = natural.toSorted((a, b) => a - b);
  let rest = available;
  for (const [index, width] of sorted.entries()) {
    const share = rest / (sorted.length - index);

    if (width > share) return natural.map((own) => Math.min(own, Math.max(share, least)));
    rest -= width;
  }
  return [...natural];
}

function alignmentOf(cell: Element): Alignment {
  const align = cell instanceof HTMLElement ? cell.style.textAlign : '';
  return align === 'right' || align === 'center' ? align : 'left';
}
