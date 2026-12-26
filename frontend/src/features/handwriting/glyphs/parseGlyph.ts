import type { PenLine, PenPoint } from '../pen/line';

export type GlyphSource = string | readonly string[];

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
