import { describe, expect, it } from 'vitest';
import { remarkColorSpans } from './remarkColorSpans';

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

function run(children: MdNode[]): MdNode {
  const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children }] };
  remarkColorSpans()(tree);
  return tree.children![0]!;
}

describe('remarkColorSpans', () => {
  it('wraps mixed text and inline math nodes inside a single color span', () => {
    const paragraph = run([
      { type: 'text', value: 'Start \\textcolor{blue}{Step 1: ' },
      { type: 'inlineMath', value: 'x + 2 = 5' },
      { type: 'text', value: ' done} end' },
    ]);

    expect(paragraph.children).toEqual([
      { type: 'text', value: 'Start ' },
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.blue' } },
        children: [
          { type: 'text', value: 'Step 1: ' },
          { type: 'inlineMath', value: 'x + 2 = 5' },
          { type: 'text', value: ' done' },
        ],
      },
      { type: 'text', value: ' end' },
    ]);
  });

  it('tracks nested braces and bold nodes across siblings', () => {
    const paragraph = run([
      { type: 'text', value: '\\textcolor{red}{Check ' },
      { type: 'strong', children: [{ type: 'text', value: 'sign' }] },
      { type: 'text', value: ' for {a, b}!} rest' },
    ]);

    expect(paragraph.children?.[0]?.type).toBe('colorSpan');
    expect(paragraph.children?.[0]?.data?.hProperties?.['data-ink-color']).toBe('ink.red');
    expect(paragraph.children?.[0]?.children).toEqual([
      { type: 'text', value: 'Check ' },
      { type: 'strong', children: [{ type: 'text', value: 'sign' }] },
      { type: 'text', value: ' for {a, b}!' },
    ]);
    expect(paragraph.children?.[1]).toEqual({ type: 'text', value: ' rest' });
  });

  it('handles nested LaTeX braces and multiple color spans on the same line', () => {
    const paragraph = run([
      {
        type: 'text',
        value:
          '\\textcolor{red}{\\text{Def: } Av = \\lambda v} and \\textcolor{blue}{\\frac{1}{2}} end',
      },
    ]);

    expect(paragraph.children).toEqual([
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.red' } },
        children: [{ type: 'text', value: '\\text{Def: } Av = \\lambda v' }],
      },
      { type: 'text', value: ' and ' },
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.blue' } },
        children: [{ type: 'text', value: '\\frac{1}{2}' }],
      },
      { type: 'text', value: ' end' },
    ]);
  });

  it('handles multiple cross-node color spans with inline math on the same line', () => {
    const paragraph = run([
      { type: 'text', value: '\\textcolor{red}{Def: ' },
      { type: 'inlineMath', value: 'Av = \\lambda v' },
      { type: 'text', value: '} | \\textcolor{blue}{Result: ' },
      { type: 'inlineMath', value: '\\frac{1}{2}' },
      { type: 'text', value: '}' },
    ]);

    expect(paragraph.children).toEqual([
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.red' } },
        children: [
          { type: 'text', value: 'Def: ' },
          { type: 'inlineMath', value: 'Av = \\lambda v' },
        ],
      },
      { type: 'text', value: ' | ' },
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.blue' } },
        children: [
          { type: 'text', value: 'Result: ' },
          { type: 'inlineMath', value: '\\frac{1}{2}' },
        ],
      },
    ]);
  });

  it('closes spans after a literal trailing backslash and caps deep nesting without overflowing', () => {
    const withSlash = run([{ type: 'text', value: '\\textcolor{red}{path\\} after' }]);
    expect(withSlash.children).toEqual([
      {
        type: 'colorSpan',
        data: { hName: 'span', hProperties: { 'data-ink-color': 'ink.red' } },
        children: [{ type: 'text', value: 'path\\' }],
      },
      { type: 'text', value: ' after' },
    ]);

    const deep = '\\textcolor{red}{'.repeat(80) + 'ok' + '}'.repeat(80);
    expect(() => run([{ type: 'text', value: deep }])).not.toThrow();
  });
});
