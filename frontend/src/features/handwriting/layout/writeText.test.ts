import { describe, expect, it } from 'vitest';
import { Hand } from '../pen/Hand';
import { writeText } from './writeText';

const write = (text: string, seed = 'x') => writeText(text, { size: 20 }, new Hand(seed));

describe('writeText', () => {
  it('leans the letters like the hand', () => {
    const leanOf = (slant: number) => {
      const points = writeText('l', { size: 100 }, new Hand('x', slant)).lines[0]!.points;
      return points[0]!.x - points.at(-2)!.x;
    };
    expect(leanOf(0.3) - leanOf(-0.05)).toBeGreaterThan(20);
  });

  it('never writes a letter the same way twice', () => {
    const { lines } = write('ooo');
    const shapes = lines.map(({ points }) =>
      points.map(({ x, y }) => [x - (points[0]?.x ?? 0), y - (points[0]?.y ?? 0)]),
    );
    expect(shapes).toHaveLength(3);
    expect(shapes[1]).not.toEqual(shapes[0]);
    expect(shapes[2]).not.toEqual(shapes[1]);
  });

  it('matches the letter height that is asked for', () => {
    const { ascent, descent } = write('H');
    expect(ascent).toBeCloseTo(20, 0);
    expect(descent).toBeLessThan(1);
    expect(write('p').descent).toBeGreaterThan(5);
  });

  it('leaves more room between words than between letters', () => {
    expect(write('ab cd').width).toBeGreaterThan(write('abcd').width + 5);
  });

  it('moves letters together that leave a hole between them', () => {
    const gap = (text: string) => write(text).width - [...text].length * 10;
    expect(gap('To')).toBeLessThan(gap('Ho'));
  });

  it('goes on from one letter to the next without lifting the pen, now and then', () => {
    const word = 'inininininin';
    // Two lines for each i, one for each n.
    expect(write(word).lines.length).toBeLessThan(18);
    expect(write(word).lines.length).toBeGreaterThan(6);
    expect(write('111111').lines).toHaveLength(6);
  });

  it('writes nothing for an empty text', () => {
    expect(write('')).toEqual({ lines: [], width: 0, ascent: 0, descent: 0 });
  });
});
