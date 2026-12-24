/** Lines of writing: where they break, how far apart they are and how straight they get. */
import type { Hand } from '../pen/Hand';
import { looseLine } from '../pen/shapes';
import { combine, lineArt, type Box, type Placed } from './box';
import type { Piece } from './pieces';

/** Every line has at least this much room, relative to the height of a capital. */
const LINE_ASCENT = 1.05;
const LINE_DESCENT = 0.35;
/** The space between two lines of the same paragraph. */
export const LINE_GAP = 0.45;

/** Lines taller than this, such as a row of matrices, need more space to look like separate ones. */
const TALL = 2.6;
const EXTRA_GAP = 0.45;

/** That space, for lines whose distance is `lineDistance` heights of a capital. */
export function lineGapFor(lineDistance: number): number {
  return Math.max(0, lineDistance - LINE_ASCENT - LINE_DESCENT);
}

export interface ParagraphOptions {
  /** Height of a capital letter. */
  size: number;
  maxWidth: number;
  /** Relative to the height of a capital. */
  lineGap?: number;
  /** For titles. */
  underlined?: boolean;
}

/** The baseline of the result is that of the first line. */
export function writeParagraph(
  pieces: readonly Piece[],
  { size, maxWidth, lineGap = LINE_GAP, underlined }: ParagraphOptions,
  hand: Hand,
): Box {
  const lines = breakLines(pieces, maxWidth).map((line) => {
    const box = writeLine(line, size, hand);
    return underlined ? underline(box, size, hand) : box;
  });
  const isTall = (line?: Box) => line !== undefined && line.ascent + line.descent > TALL * size;
  return stack(lines, (index) => {
    const isBesideTall = isTall(lines[index - 1]) || isTall(lines[index]);
    return (lineGap + (isBesideTall ? EXTRA_GAP : 0)) * size;
  });
}

/** Boxes below each other. The baseline of the result is that of the first one. */
export function stack(boxes: readonly Box[], gapBefore: (index: number) => number): Box {
  let y = 0;
  let previous: Box | undefined;
  const parts = boxes.map((box, index): Placed => {
    if (previous) y += previous.descent + gapBefore(index) + box.ascent;
    previous = box;
    return { box, x: 0, y };
  });
  return combine(parts);
}

function breakLines(pieces: readonly Piece[], maxWidth: number): Piece[][] {
  const lines: Piece[][] = [];
  let width = Infinity;
  for (const chunk of unbreakableChunks(pieces)) {
    const [first] = chunk;
    if (!first) continue;
    const needed = widthOf(chunk);
    const line = lines.at(-1);
    if (line && !first.startsLine && width + first.gap + needed <= maxWidth) {
      line.push(...chunk);
      width += first.gap + needed;
    } else {
      lines.push(chunk);
      width = needed;
    }
  }
  return lines;
}

/** Pieces that have to stay together, such as a word and the comma after it. */
function unbreakableChunks(pieces: readonly Piece[]): Piece[][] {
  const chunks: Piece[][] = [];
  for (const piece of pieces) {
    const chunk = chunks.at(-1);
    if (chunk && !piece.breakable && !piece.startsLine) chunk.push(piece);
    else chunks.push([piece]);
  }
  return chunks;
}

function widthOf(chunk: readonly Piece[]): number {
  return chunk.reduce((sum, { box, gap }, index) => sum + box.width + (index > 0 ? gap : 0), 0);
}

function writeLine(line: readonly Piece[], size: number, hand: Hand): Box {
  // Without ruled paper, a line does not start exactly at the margin, climbs or falls a little and
  // sways around its direction.
  const slope = hand.vary(0.008);
  let x = hand.vary(0.12 * size);
  let sway = 0;
  const parts = inVisualOrder(line).map(({ box, gap }, index): Placed => {
    if (index > 0) x += gap;
    sway = sway * 0.7 + hand.vary(0.035 * size);
    const part = { box, x, y: slope * x + sway };
    x += box.width;
    return part;
  });
  const box = combine(parts, x);
  return {
    ...box,
    ascent: Math.max(box.ascent, LINE_ASCENT * size),
    descent: Math.max(box.descent, LINE_DESCENT * size),
  };
}

/** From left to right: neighboring words of a right-to-left script swap their places. */
function inVisualOrder(line: readonly Piece[]): Piece[] {
  const ordered: Piece[] = [];
  let run: Piece[] = [];
  const endRun = () => {
    const gaps = run.map((piece) => piece.gap);
    ordered.push(...run.toReversed().map((piece, index) => ({ ...piece, gap: gaps[index] ?? 0 })));
    run = [];
  };
  for (const piece of line) {
    if (piece.isRightToLeft) run.push(piece);
    else {
      endRun();
      ordered.push(piece);
    }
  }
  endRun();
  return ordered;
}

function underline(box: Box, size: number, hand: Hand): Box {
  const y = 0.36 * size;
  const from = { x: hand.vary(0.1 * size), y: y + hand.vary(0.05 * size) };
  const to = { x: box.width + hand.vary(0.25 * size), y: y + hand.vary(0.08 * size) };
  return combine([{ box, x: 0, y: 0 }, lineArt([looseLine(from, to, size, hand)])], box.width);
}
