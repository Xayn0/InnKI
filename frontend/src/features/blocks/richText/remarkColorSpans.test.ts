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
});
