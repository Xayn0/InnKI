import { describe, expect, it } from 'vitest';
import type { BlockData, BlockElement, CanvasElement, SceneData } from './types';
import { isCanvasElement, readScene } from './validation';

const BASE = { author: 'user', createdAt: 0, x: 1, y: 2, width: 30, height: 0 } as const;

const stroke: CanvasElement = {
  ...BASE,
  id: 'stroke',
  type: 'stroke',
  tool: 'pen',
  color: 'ink.default',
  size: 2.5,
  simulatePressure: false,
  points: [0, 0, 0.5, 30, 0, 1],
};
const text: CanvasElement = {
  ...BASE,
  id: 'text',
  type: 'text',
  text: 'Let $x$',
  fontSize: 20,
  color: 'ink.blue',
};
const annotation: CanvasElement = {
  ...BASE,
  id: 'annotation',
  type: 'annotation',
  style: 'circle',
  color: 'ink.ai',
  note: undefined,
  noteOffset: { x: 4, y: -5 },
};
const page: CanvasElement = {
  ...BASE,
  id: 'page',
  type: 'pdf-page',
  locked: true,
  assetId: 'a',
  pageNumber: 1,
};
const image: CanvasElement = { ...BASE, id: 'image', type: 'image', assetId: 'a' };
const markdown = block({ kind: 'markdown', markdown: '# Hi', title: undefined });
const graph = block({
  kind: 'graph',
  title: 'G',
  graph: {
    directed: true,
    nodes: [{ id: 'a', label: 'A' }],
    edges: [{ from: 'a', to: 'a' }],
    layout: 'circle',
  },
});
const plot = block({
  kind: 'plot',
  plot: {
    xRange: [0, 1],
    series: [
      {
        label: 'f',
        points: [
          [0, null],
          [1, 1e300],
        ],
      },
    ],
  },
});

function block(data: BlockData): BlockElement {
  return { ...BASE, id: `block-${data.kind}`, type: 'block', data };
}

const large = { ...block({ kind: 'markdown', markdown: 'Large' }), id: 'large', scale: 6.5 };
const largeMark: CanvasElement = { ...annotation, id: 'large-mark', scale: 6.5 };

const ALL = [stroke, text, annotation, page, image, markdown, graph, plot, large, largeMark];

describe('isCanvasElement', () => {
  it.each(ALL)('accepts $id', (element) => {
    expect(isCanvasElement(element)).toBe(true);
    expect(isCanvasElement(JSON.parse(JSON.stringify(element)))).toBe(true);
  });

  it.each([
    ['nothing', null],
    ['a list', [stroke]],
    ['an unknown type', { ...text, type: 'video' }],
    ['a type every object has', { ...text, type: 'toString' }],
    ['text that is a number', { ...text, text: 5 }],
    ['a position that is not a number', { ...text, x: null }],
    ['an infinite size', { ...text, width: Infinity }],
    ['a negative size', { ...text, height: -1 }],
    ['a block without any scale', { ...large, scale: 0 }],
    ['a mark with a scale that is not a number', { ...annotation, scale: '2' }],
    ['a position that would overflow', { ...text, x: 1e308 }],
    ['a stroke without points', { ...stroke, points: [] }],
    ['a stroke with half a point', { ...stroke, points: [0, 0, 0.5, 1] }],
    ['a stroke with a broken point', { ...stroke, points: [0, 'a', 0.5] }],
    ['a page number that is not whole', { ...page, pageNumber: 1.5 }],
    ['an unknown mark', { ...annotation, style: 'star' }],
    ['a note that is not text', { ...annotation, note: {} }],
    ['a block without data', { ...markdown, data: undefined }],
    ['a block of an unknown kind', { ...markdown, data: { kind: 'html', html: '' } }],
    ['Markdown that is not text', { ...markdown, data: { kind: 'markdown', markdown: 1 } }],
    ['a graph without nodes', { ...graph, data: { kind: 'graph', graph: { directed: true } } }],
    ['a plot without a range', { ...plot, data: { kind: 'plot', plot: { series: [] } } }],
  ])('rejects %s', (_name, value) => {
    expect(isCanvasElement(value)).toBe(false);
  });
});

describe('readScene', () => {
  const sceneOf = (...elements: CanvasElement[]): SceneData => ({
    version: 1,
    paper: 'grid',
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map(({ id }) => id),
  });

  it('keeps a valid scene as it is', () => {
    const valid = sceneOf(...ALL);
    expect(readScene(valid)).toEqual(valid);
    expect(readScene(valid).elements['stroke']).toBe(stroke);
  });

  it('drops invalid elements and keeps the rest in order', () => {
    const { elements, ...rest } = sceneOf(stroke, text, page);
    const damaged = { ...rest, elements: { ...elements, text: { ...text, text: 5 } } };
    expect(readScene(damaged)).toEqual(sceneOf(stroke, page));
  });

  it('repairs an order that does not match the elements', () => {
    const { elements } = sceneOf(stroke, text);
    const repaired = readScene({ elements, order: ['gone', 'text', 3, 'text'] });
    expect(repaired.order).toEqual(['text', 'stroke']);
  });

  it('turns anything else into an empty scene', () => {
    for (const value of [undefined, null, 'scene', [], { elements: [], order: {} }]) {
      expect(readScene(value)).toEqual({ version: 1, elements: {}, order: [], paper: 'dots' });
    }
  });
});
