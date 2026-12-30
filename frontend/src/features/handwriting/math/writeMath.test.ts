import { beforeAll, describe, expect, it } from 'vitest';
import { loadRichText, type RichText } from '@/features/blocks';
import type { Box } from '../layout/box';
import { joinPieces } from '../layout/pieces';
import { Hand } from '../pen/Hand';
import { mathPieces, mathStyle, writeMath } from './writeMath';

const SIZE = 20;
let richText: RichText | null = null;

beforeAll(async () => {
  richText = await loadRichText();
});

function parse(latex: string, display: boolean): Element {
  const container = document.createElement('div');
  container.innerHTML = richText?.renderFormula(latex, display) ?? '';
  const math = container.querySelector('math');
  if (!math) throw new Error(`KaTeX cannot read ${latex}`);
  return math;
}

function write(latex: string, display = true): Box {
  return writeMath(parse(latex, display), mathStyle(SIZE, display), new Hand(latex));
}

function rangeOf({ lines }: Box, line: number) {
  const points = lines.at(line)?.points ?? [];
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

describe('writeMath', () => {
  it('writes exponents small and high, and indices small and low', () => {
    const exponent = rangeOf(write('2^2'), 1);
    const index = rangeOf(write('2_2'), 1);
    expect(exponent.bottom - exponent.top).toBeLessThan(0.8 * SIZE);
    expect(exponent.bottom).toBeLessThan(-0.4 * SIZE);
    expect(index.bottom).toBeGreaterThan(0.1 * SIZE);
    expect(index.left).toBeGreaterThan(rangeOf(write('2_2'), 0).left + 0.3 * SIZE);
  });

  it('puts the parts of a fraction above and below its bar', () => {
    const box = write('\\frac{2}{3}');
    const [over, bar, under] = [0, 1, 2].map((line) => rangeOf(box, line));
    expect(box.lines).toHaveLength(3);
    expect(over!.bottom).toBeLessThan(bar!.top);
    expect(under!.top).toBeGreaterThan(bar!.bottom);
    expect(bar!.left).toBeLessThan(over!.left);
    expect(bar!.right).toBeGreaterThan(over!.right);
  });

  it('draws no bar in a binomial coefficient', () => {
    expect(write('\\binom{2}{3}').lines).toHaveLength(4);
  });

  it('makes brackets as tall as what is in them, also without \\left and \\right', () => {
    const fraction = write('\\frac{2}{3}');
    for (const latex of ['\\left(\\frac{2}{3}\\right)', '(\\frac{2}{3})', '(\\frac{2}{3})^2']) {
      const bracket = rangeOf(write(latex), 0);
      expect(bracket.top).toBeLessThan(-0.95 * fraction.ascent);
      expect(bracket.bottom).toBeGreaterThan(0.95 * fraction.descent);
    }
  });

  it('does not take a factorial for a closing bracket', () => {
    const box = write('(2! + 3)');
    expect(rangeOf(box, 0).bottom - rangeOf(box, 0).top).toBeCloseTo(
      rangeOf(box, -1).bottom - rangeOf(box, -1).top,
      -1,
    );
  });

  it('puts limits above and below a sum in display style, and beside it in a line of text', () => {
    const displayed = write('\\sum_{2}^{3}');
    const inline = write('\\sum_{2}^{3}', false);
    expect(displayed.ascent).toBeGreaterThan(1.5 * SIZE);
    expect(inline.ascent).toBeLessThan(1.5 * SIZE);
    expect(inline.width).toBeGreaterThan(displayed.width);
  });

  it('covers the content of a root with one line', () => {
    const box = write('\\sqrt{2222}');
    const root = rangeOf(box, 0);
    expect(box.lines).toHaveLength(5);
    expect(root.top).toBeLessThan(rangeOf(box, 1).top);
    expect(root.right).toBeGreaterThan(rangeOf(box, 4).right - 0.1 * SIZE);
  });

  it('arranges a matrix in rows and columns around the middle of the line', () => {
    const box = write('\\begin{pmatrix} 2 & 3 \\\\ 5 & 6 \\end{pmatrix}');
    const [, a, b, c, d] = [0, 1, 2, 3, 4].map((line) => rangeOf(box, line));
    expect(b!.left).toBeGreaterThan(a!.right);
    expect(c!.top).toBeGreaterThan(a!.bottom);
    expect(Math.abs(d!.left - b!.left)).toBeLessThan(0.5 * SIZE);
    expect(box.ascent - box.descent).toBeCloseTo(2 * 0.32 * SIZE, 0);
  });

  it('leaves room around operators, but not after a sign', () => {
    const gapAfter = (line: number, latex: string) => {
      const math = parse(latex, true);
      const gaps = Array.from({ length: 30 }, (_, seed) => {
        const box = writeMath(math, mathStyle(SIZE, true), new Hand(String(seed)));
        return rangeOf(box, line + 1).left - rangeOf(box, line).right;
      });
      return gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
    };
    const afterSign = gapAfter(0, '-3');
    expect(gapAfter(1, '3-3')).toBeGreaterThan(afterSign + 0.1 * SIZE);

    expect(gapAfter(3, '3=-3')).toBeCloseTo(afterSign, 0);
  });

  it('puts what is on an arrow above it, and makes the arrow as long', () => {
    for (const arrow of ['\\xrightarrow{R_2 - 3R_1}', '\\overset{R_2 - 3R_1}{\\longrightarrow}']) {
      const box = write(arrow);
      const shaft = rangeOf(box, -2);
      expect(rangeOf(box, 0).bottom).toBeLessThan(shaft.top);
      expect(shaft.right - shaft.left).toBeGreaterThan(2.5 * SIZE);
    }
    const equal = write('\\overset{!}{=}');
    expect(rangeOf(equal, 0).bottom).toBeLessThan(rangeOf(equal, -2).top);
  });

  it('puts a condition below an operator of several words', () => {
    const box = write('\\underset{2}{\\arg\\max}');
    expect(rangeOf(box, -1).top).toBeGreaterThan(0.2 * SIZE);
  });

  it('strikes out terms and draws boxes around results', () => {
    expect(write('\\cancel{2}').lines).toHaveLength(2);
    const box = write('\\boxed{2}');
    expect(rangeOf(box, 0).left).toBeLessThan(rangeOf(box, 1).left);
    expect(rangeOf(box, 0).bottom).toBeGreaterThan(rangeOf(box, 1).bottom);

    const [x, strike] = [write('x'), rangeOf(write('\\cancel{x}'), -1)];
    expect(strike.right - strike.left).toBeGreaterThan(x.width + 0.3 * SIZE);
  });

  it('writes everything that KaTeX can read, without losing its place', () => {
    const formulas = [
      '\\begin{cases} x & \\text{if } x > 0 \\\\ 0 & \\text{else} \\end{cases}',
      '\\left.\\frac{\\partial f}{\\partial x}\\right|_{x=0} \\pmod 5',
      '\\overbrace{a+b}^{n} \\underbrace{c}_{m} \\hat{x} \\vec{v} \\overline{AB} \\xrightarrow{n \\to \\infty}',
      '\\begin{array}{c|c} a & b \\\\ \\hline c & d \\end{array} \\tag{1}',
      '\\mathcal{L} \\mathbb{R} \\mathbf{x} \\, \\! \\: \\; \\phantom{x} \\iint_D \\color{red}{x}',
      '',
    ];
    for (const latex of formulas) {
      const { lines, width, ascent, descent } = write(latex);
      const numbers = lines.flatMap(({ points }) => points.flatMap(({ x, y }) => [x, y]));
      expect([...numbers, width, ascent, descent].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('mathPieces', () => {
  const pieces = (latex: string) =>
    mathPieces(parse(latex, false), mathStyle(SIZE, false), new Hand('x'));

  it('can go on in a new line after an operator or a comma, but not inside of brackets', () => {
    const breaks = (latex: string) => pieces(latex).filter(({ breakable }) => breakable).length;
    expect(breaks('a = b + c')).toBe(2);
    expect(breaks('\\{a\\}, \\{b\\}')).toBe(1);
    expect(breaks('\\{a, b\\}')).toBe(0);
  });

  it('gives the same formula in one line as writeMath', () => {
    expect(joinPieces(pieces('a = b'))).toEqual(
      writeMath(parse('a = b', false), mathStyle(SIZE, false), new Hand('x')),
    );
  });

  it('honors mathcolor and style color attributes on mrow, mi, mo, and mtext', () => {
    const container = document.createElement('div');
    container.innerHTML =
      '<math><mrow style="color: red"><mi>A</mi><mi mathcolor="blue">v</mi><mo style="color: green">=</mo><mtext mathcolor="orange">ok</mtext></mrow></math>';
    const math = container.querySelector('math')!;
    const box = writeMath(math, mathStyle(SIZE, false), new Hand('color'));
    const colors = new Set(box.lines.map((line) => line.color));
    expect(colors).toContain('ink.red');
    expect(colors).toContain('ink.blue');
    expect(colors).toContain('ink.green');
    expect(colors).toContain('ink.orange');
  });
});
