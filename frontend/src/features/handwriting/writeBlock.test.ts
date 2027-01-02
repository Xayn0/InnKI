import { describe, expect, it } from 'vitest';
import { isCanvasElement } from '@/features/canvas';
import { rectUnion } from '@/features/canvas/model/geometry';
import type { BlockData, StrokeElement } from '@/features/canvas/model/types';
import { writeByHand } from './index';

const STYLE = { color: 'ink.blue', size: 2, letterHeight: 20 };

const markdown = (text: string, title?: string): BlockData => ({
  kind: 'markdown',
  markdown: text,
  title,
});

async function strokesOf(data: BlockData, maxWidth = 600): Promise<StrokeElement[]> {
  return (await writeByHand(data, STYLE, maxWidth)).strokes;
}

function rules(strokes: readonly StrokeElement[]): StrokeElement[] {
  return strokes.filter(({ width, height }) => width > 60 && height < 8);
}

const EXAMPLES: Array<[string, BlockData]> = [
  ['subsets', markdown('- Size 1: $\\{a\\}, \\{b\\}$\n- Size 2: $\\{a, b\\}$', 'Subsets of S')],
  ['a table', markdown('| n | $f_n(x)$ |\n|---|---|\n| 1 | $x^2 + 1$ |\n| 2 | $\\frac{1}{x}$ |')],
  ['a matrix', markdown('$$\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$$')],
  [
    'prose',
    markdown('# Lösung\n\nFür **alle** x: `code`\n\n> quote\n\n1. one\n   - two\n\n---\n\ndone'),
  ],
  [
    'a graph',
    {
      kind: 'graph',
      title: 'G',
      graph: {
        directed: true,
        layout: 'circle',
        nodes: ['1', '2', '3'].map((id) => ({ id, label: id })),
        edges: [
          { from: '1', to: '2', label: 'a' },
          { from: '2', to: '2' },
        ],
      },
    },
  ],
  [
    'a plot',
    {
      kind: 'plot',
      plot: {
        xLabel: 'x',
        xRange: [0, 2],
        series: ['$x^2$', 'x'].map((label) => ({
          label,
          points: [0, 0.5, 1, 1.5, 2].map((x): [number, number] => [x, x * x]),
        })),
      },
    },
  ],
];

describe('writeByHand', () => {
  it.each(EXAMPLES)('turns %s into valid strokes that start at (0, 0)', async (name, data) => {
    const { strokes, size } = await writeByHand(data, STYLE, 600);
    expect(strokes.length).toBeGreaterThan(3);
    expect(strokes.every(isCanvasElement)).toBe(true);
    const allowedColors =
      name === 'a plot'
        ? new Set(['ink.blue', 'ink.red', 'ink.green', 'ink.orange'])
        : new Set(['ink.blue']);
    expect(strokes.every(({ color, size: pen }) => allowedColors.has(color) && pen === 2)).toBe(
      true,
    );
    const bounds = rectUnion(strokes)!;
    expect(bounds.x).toBeCloseTo(0);
    expect(bounds.y).toBeCloseTo(0);
    expect(bounds.width).toBeCloseTo(size.width);
    expect(bounds.height).toBeCloseTo(size.height);
    expect(size.width).toBeLessThan(610);
  });

  it.each(EXAMPLES)('writes %s the same way every time', async (_name, data) => {
    const [first, second] = [await strokesOf(data), await strokesOf(structuredClone(data))];
    expect(second.map(({ x, y, points }) => ({ x, y, points }))).toEqual(
      first.map(({ x, y, points }) => ({ x, y, points })),
    );
  });

  it('wraps lines at the given width', async () => {
    const text = markdown('one two three four five six seven eight nine ten');
    const [wide, narrow] = [
      await writeByHand(text, STYLE, 1000),
      await writeByHand(text, STYLE, 200),
    ];
    expect(narrow.size.width).toBeLessThan(210);
    expect(narrow.size.height).toBeGreaterThan(2.5 * wide.size.height);
  });

  it('writes as large as it is told to', async () => {
    const small = await writeByHand(markdown('H'), STYLE, 600);
    const large = await writeByHand(markdown('H'), { ...STYLE, letterHeight: 60 }, 600);
    expect(small.size.height).toBeGreaterThan(17);
    expect(small.size.height).toBeLessThan(26);
    expect(large.size.height).toBeGreaterThan(2.5 * small.size.height);
  });

  it('underlines the title and nothing else', async () => {
    expect(rules(await strokesOf(markdown('Some text', 'A title')))).toHaveLength(1);
    expect(rules(await strokesOf(markdown('Some text')))).toHaveLength(0);
  });

  it('draws tables with few lines: one under the header and one between two columns', async () => {
    const table = markdown('| aaaa | bbbb |\n|---|---|\n| cc | dd |\n| ee | ff |\n| gg | hh |');
    const strokes = await strokesOf(table);
    expect(rules(strokes)).toHaveLength(1);
    expect(strokes.filter(({ height }) => height > 60)).toHaveLength(1);
  });

  it('draws blank 3x3 tables as legible grids with non-collapsing columns and all row dividers', async () => {
    const blankGrid = markdown('| | | |\n|---|---|---|\n| | | |\n| | | |');
    const result = await writeByHand(blankGrid, STYLE, 600);
    const horizontal = rules(result.strokes);
    const vertical = result.strokes.filter(({ height, width }) => height > 60 && width < 20);
    expect(horizontal).toHaveLength(2);
    expect(vertical).toHaveLength(2);
    expect(result.size.width).toBeGreaterThan(140);
    expect(result.size.height).toBeGreaterThan(100);
    expect(Math.abs(vertical[1]!.x - vertical[0]!.x)).toBeGreaterThan(50);
  });

  it('draws board tables with short single-character cells with horizontal dividers for every row', async () => {
    const board = markdown('| X | | O |\n|---|---|---|\n| | X | |\n| O | | |');
    const result = await writeByHand(board, STYLE, 600);
    expect(rules(result.strokes)).toHaveLength(2);
    expect(result.strokes.filter(({ height, width }) => height > 60 && width < 20)).toHaveLength(2);
  });

  it('writes nothing for an empty text', async () => {
    expect(await writeByHand(markdown(''), STYLE, 600)).toEqual({
      strokes: [],
      size: { width: 0, height: 0 },
    });
  });

  it('colors individual words when \\textcolor spans appear in prose', async () => {
    const strokes = await strokesOf(
      markdown('\\textcolor{red}{hello} \\textcolor{#3cb44b}{world} plain'),
    );
    const colors = new Set(strokes.map(({ color }) => color));
    expect(colors).toContain('ink.red');
    expect(colors).toContain('#3cb44b');
    expect(colors).toContain('ink.blue');
  });

  it('preserves \\textcolor colors inside math formulas including fraction bars', async () => {
    const strokes = await strokesOf(
      markdown('$\\textcolor{red}{x} + \\textcolor{#4363d8}{\\frac{1}{2}}$'),
    );
    const colors = new Set(strokes.map(({ color }) => color));
    expect(colors).toContain('ink.red');
    expect(colors).toContain('#4363d8');
    expect(colors).toContain('ink.blue');
  });

  it('preserves \\textcolor across mixed text and inline math', async () => {
    const strokes = await strokesOf(markdown('\\textcolor{red}{Note $x + 1$} plain'));
    const colors = new Set(strokes.map(({ color }) => color));
    expect(colors).toContain('ink.red');
    expect(colors).toContain('ink.blue');
  });

  it('preserves word spacing between adjacent colored spans', async () => {
    const strokes = await strokesOf(markdown('\\textcolor{red}{Alpha}\\textcolor{blue}{Beta}'));
    const redStrokes = strokes.filter((s) => s.color === 'ink.red');
    const blueStrokes = strokes.filter((s) => s.color === 'ink.blue');
    expect(redStrokes.length).toBeGreaterThan(0);
    expect(blueStrokes.length).toBeGreaterThan(0);
    const redRight = Math.max(...redStrokes.map((s) => s.x + s.width));
    const blueLeft = Math.min(...blueStrokes.map((s) => s.x));
    expect(blueLeft - redRight).toBeGreaterThan(5);
  });

  it('keeps mid-word color changes joined without a word space', async () => {
    const strokes = await strokesOf(markdown('\\textcolor{red}{un}\\textcolor{blue}{known}'));
    const redStrokes = strokes.filter((s) => s.color === 'ink.red');
    const blueStrokes = strokes.filter((s) => s.color === 'ink.blue');
    expect(redStrokes.length).toBeGreaterThan(0);
    expect(blueStrokes.length).toBeGreaterThan(0);
    const redRight = Math.max(...redStrokes.map((s) => s.x + s.width));
    const redTop = Math.min(...redStrokes.map((s) => s.y));
    const redBottom = Math.max(...redStrokes.map((s) => s.y + s.height));
    const blueLeft = Math.min(...blueStrokes.map((s) => s.x));
    const blueTop = Math.min(...blueStrokes.map((s) => s.y));
    const blueBottom = Math.max(...blueStrokes.map((s) => s.y + s.height));
    expect(blueTop).toBeLessThan(redBottom);
    expect(redTop).toBeLessThan(blueBottom);
    expect(blueLeft - redRight).toBeGreaterThan(-6);
    expect(blueLeft - redRight).toBeLessThan(6);

    const wrapped = await strokesOf(
      markdown('alpha beta \\textcolor{red}{un}\\textcolor{blue}{known}'),
      180,
    );
    const wRed = wrapped.filter((s) => s.color === 'ink.red');
    const wBlue = wrapped.filter((s) => s.color === 'ink.blue');
    expect(wRed.length).toBeGreaterThan(0);
    expect(wBlue.length).toBeGreaterThan(0);
    expect(Math.min(...wBlue.map((s) => s.y))).toBeLessThan(
      Math.max(...wRed.map((s) => s.y + s.height)),
    );
    expect(Math.min(...wRed.map((s) => s.y))).toBeLessThan(
      Math.max(...wBlue.map((s) => s.y + s.height)),
    );
  });

  it('expands wrapped multi-line table headers so the row-1 horizontal rule never slices header text', async () => {
    const table = markdown(
      [
        '| Algorithm | Time Complexity | Space Complexity | Stable |',
        '|---|---|---|---|',
        '| Merge | O(n log n) | O(n) | Yes |',
        '| Quick | O(n log n) | O(log n) | No |',
      ].join('\n'),
    );
    const strokes = await strokesOf(table, 320);
    const horizontalRules = rules(strokes);
    expect(horizontalRules).toHaveLength(1);
    const rule = horizontalRules[0]!;
    const ruleTop = rule.y;
    const ruleBottom = rule.y + rule.height;
    const headerStrokes = strokes.filter(
      (s) => s !== rule && s.width < 60 && s.height < 60 && s.y < ruleTop,
    );
    expect(headerStrokes.length).toBeGreaterThan(10);
    for (const stroke of headerStrokes) {
      expect(stroke.y + stroke.height).toBeLessThanOrEqual(ruleBottom);
      expect(stroke.y + stroke.height).toBeLessThan(ruleTop + 4);
    }
  });
});
