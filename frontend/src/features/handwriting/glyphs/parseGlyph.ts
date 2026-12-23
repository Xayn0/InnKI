/**
 * Glyphs are written down as the points that the pen passes through, in the order a hand draws them:
 *
 *   '4,54 4,28 3,0 / 7,33 20,53 33,48 36,28 36,7 45,1'
 *
 * `|` lifts the pen. `/` keeps it on the paper, but the point before it is a sharp corner. Between
 * corners the line is a smooth curve. y points up, 0 is the baseline and 100 the height of a capital.
 */
import type { PenLine, PenPoint } from '../pen/line';

/** One or more ways to write the same character. */
export type GlyphSource = string | readonly string[];

/** With y pointing down, as on the canvas. */
export function parseGlyph(source: string): PenLine[] {
  return source.split('|').map((line) => {
    const points: PenPoint[] = [];
    for (const token of line.trim().split(/\s+/)) {
      const last = points.at(-1);
      if (token === '/') {
        if (last) last.corner = true;
        continue;
      }
      const [x = 0, y = 0] = token.split(',').map(Number);
      points.push({ x, y: -y });
    }
    return { points };
  });
}
