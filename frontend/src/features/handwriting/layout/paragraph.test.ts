import { describe, expect, it } from 'vitest';
import { Hand } from '../pen/Hand';
import type { Box } from './box';
import { writeParagraph } from './paragraph';
import type { Piece } from './pieces';

/** Pieces are recognized by their only line, which starts at their origin. */
function piece(width: number, options: Partial<Piece> = {}): Piece {
  const lines = [{ points: [{ x: 0, y: 0 }] }];
  return { box: { lines, width, ascent: 8, descent: 0 }, gap: 5, breakable: true, ...options };
}

function origins({ lines }: Box) {
  return lines.map(({ points }) => points[0] ?? { x: NaN, y: NaN });
}

/** The number of pieces on each line of writing. */
function lineLengths(pieces: Piece[], maxWidth = 100): number[] {
  const rows: number[] = [];
  let y = -Infinity;
  for (const origin of origins(writeParagraph(pieces, { size: 10, maxWidth }, new Hand('x')))) {
    if (origin.y > y + 5) rows.push(0);
    rows[rows.length - 1]! += 1;
    y = origin.y;
  }
  return rows;
}

describe('writeParagraph', () => {
  it('leaves more space around a line that is tall, such as a row of matrices', () => {
    const blankBetween = (ascent: number) => {
      const box = { ...piece(80).box, ascent };
      const pieces = [piece(80, { box }), piece(80, { box })];
      const paragraph = writeParagraph(pieces, { size: 10, maxWidth: 100 }, new Hand('x'));
      return paragraph.descent + paragraph.ascent - 2 * ascent;
    };
    expect(blankBetween(30)).toBeGreaterThan(blankBetween(15) + 4);
  });

  it('starts a new line when the next piece does not fit', () => {
    expect(lineLengths([piece(40), piece(40), piece(40)])).toEqual([2, 1]);
    expect(lineLengths([piece(40), piece(40), piece(40)], 130)).toEqual([3]);
  });

  it('keeps pieces together that must not be divided, such as a comma and its word', () => {
    expect(lineLengths([piece(50), piece(40), piece(9, { breakable: false })])).toEqual([1, 2]);
  });

  it('starts a new line where it has to, and gives long pieces a line of their own', () => {
    expect(lineLengths([piece(10), piece(10, { startsLine: true })])).toEqual([1, 1]);
    expect(lineLengths([piece(10), piece(300), piece(10)])).toEqual([1, 1, 1]);
  });

  it('puts words of right-to-left scripts in their visual order', () => {
    const word = piece(20, { isRightToLeft: true });
    const [first, second, third, last] = origins(
      writeParagraph(
        [piece(10), word, piece(30, { isRightToLeft: true }), piece(10)],
        { size: 10, maxWidth: 200 },
        new Hand('x'),
      ),
    );
    // The third piece is written first of the two, so the wider word is on the left.
    expect(second!.x - first!.x).toBeCloseTo(15);
    expect(third!.x - second!.x).toBeCloseTo(35);
    expect(last!.x - third!.x).toBeCloseTo(25);
  });

  it('underlines titles', () => {
    const { lines } = writeParagraph(
      [piece(60)],
      { size: 10, maxWidth: 100, underlined: true },
      new Hand('x'),
    );
    const underline = lines.at(-1)!.points;
    expect(lines).toHaveLength(2);
    expect(underline.every(({ y }) => y > 1 && y < 6)).toBe(true);
    expect(underline.at(-1)!.x - underline[0]!.x).toBeGreaterThan(50);
  });
});
