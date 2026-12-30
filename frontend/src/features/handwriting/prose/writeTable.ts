import type { Box } from '../layout/box';
import { arrangeGrid, type Alignment } from '../layout/grid';
import { writeParagraph } from '../layout/paragraph';
import { joinPieces, type Piece } from '../layout/pieces';
import { writeInline, type Writing } from './writeInline';

const COLUMN_GAP = 1.1;
const ROW_GAP = 0.85;
const GRID_ROW_GAP = 1.4;
const GRID_EMPTY_ASCENT = 1.5;
const EMPTY_CELL_WIDTH = 2.2;
const NARROWEST_COLUMN = 2.5;

export function writeTable(table: Element, writing: Writing): Box {
  const { size, maxWidth, lineGap, hand } = writing;
  const rows = [...table.querySelectorAll('tr')].map((row) => [...row.children]);
  const gridBoard = isGridBoard(rows);
  const pieces = rows.map((cells) => cells.map((cell) => writeInline(cell.childNodes, writing)));
  const widths = columnWidths(pieces, maxWidth, size, gridBoard);
  const emptyAscent = gridBoard ? GRID_EMPTY_ASCENT * size : size;
  const boxes = pieces.map((row) =>
    row.map((cell, column) => {
      const box = writeParagraph(
        cell,
        { size, maxWidth: widths[column] ?? maxWidth, lineGap },
        hand,
      );
      const minAscent = cell.length === 0 ? emptyAscent : size;
      return withInkBounds(box, minAscent);
    }),
  );
  const alignments = (rows[0] ?? []).map((cell) => alignmentOf(cell, gridBoard));
  return arrangeGrid(
    boxes,
    {
      rowGap: (gridBoard ? GRID_ROW_GAP : ROW_GAP) * size,
      align: (column) => alignments[column] ?? (gridBoard ? 'center' : 'left'),
      gap: () => COLUMN_GAP * size,
      hasLineBefore: {
        row: (row) => (gridBoard ? row > 0 : row === 1),
        column: (column) => column > 0,
      },
      minColumnWidth: gridBoard ? EMPTY_CELL_WIDTH * size : 0,
      emptyColumnWidth: EMPTY_CELL_WIDTH * size,
    },
    size,
    hand,
  );
}

function isGridBoard(rows: readonly Element[][]): boolean {
  const colCount = Math.max(0, ...rows.map((row) => row.length));
  if (rows.length < 2 || colCount < 2) return false;
  const allShort = rows.every((row) =>
    row.every((cell) => (cell.textContent?.trim().length ?? 0) <= 2),
  );
  const header = rows[0] ?? [];
  const emptyHeader =
    header.length > 0 && header.every((cell) => (cell.textContent?.trim().length ?? 0) === 0);
  return allShort || emptyHeader;
}

function columnWidths(
  rows: ReadonlyArray<ReadonlyArray<readonly Piece[]>>,
  maxWidth: number,
  size: number,
  gridBoard: boolean,
): number[] {
  const count = Math.max(0, ...rows.map((row) => row.length));
  const emptyMin = EMPTY_CELL_WIDTH * size;
  const natural = Array.from({ length: count }, (_, column) => {
    const widest = Math.max(0, ...rows.map((row) => joinPieces(row[column] ?? []).width * 1.001));
    if (widest === 0 || gridBoard) return Math.max(emptyMin, widest);
    return widest;
  });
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

function alignmentOf(cell: Element, gridBoard: boolean): Alignment {
  const align = cell instanceof HTMLElement ? cell.style.textAlign : '';
  if (align === 'right' || align === 'center' || align === 'left') return align;
  return gridBoard ? 'center' : 'left';
}

function withInkBounds(box: Box, minAscent: number): Box {
  let minY = 0;
  let maxY = 0;
  for (const line of box.lines) {
    for (const point of line.points) {
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return {
    ...box,
    ascent: Math.max(box.ascent, minAscent, -minY),
    descent: Math.max(box.descent, maxY),
  };
}
