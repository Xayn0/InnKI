import { describe, expect, it } from 'vitest';
import { distanceToSegment, rectsIntersect } from '@/features/canvas/model/geometry';
import type { GraphSpec, Rect } from '@/features/canvas/model/types';
import { drawGraph } from './drawGraph';
import type { EdgeDrawing, PlacedNode } from './types';

type EdgeTuple = [from: string, to: string, label?: string];

function graph(
  layout: GraphSpec['layout'],
  nodes: string,
  edges: EdgeTuple[],
  directed = false,
): GraphSpec {
  return {
    layout,
    directed,
    nodes: nodes.split(' ').map((id) => ({ id, label: id })),
    edges: edges.map(([from, to, label]) => ({ from, to, label })),
  };
}

const TREE: EdgeTuple[] = [
  ['a', 'b'],
  ['a', 'c'],
  ['b', 'd'],
  ['b', 'e'],
  ['c', 'f'],
];

function box({ center, width, height }: PlacedNode): Rect {
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

function nodeNamed(nodes: PlacedNode[], label: string): PlacedNode {
  const node = nodes.find((candidate) => candidate.label === label);
  if (!node) throw new Error(`No node ${label}`);
  return node;
}

/** Shortest distance between a node's center and a drawn edge. */
function clearance(edge: EdgeDrawing, node: PlacedNode): number {
  return Math.min(
    ...edge.outline
      .slice(1)
      .map((point, index) => distanceToSegment(node.center, edge.outline[index]!, point)),
  );
}

describe.each(['circle', 'layered', 'grid', 'force'] as const)('%s layout', (layout) => {
  const spec = graph(layout, 'a b c d e f long-label-1 long-label-2', [
    ...TREE,
    ['f', 'long-label-1'],
    ['long-label-1', 'long-label-2'],
  ]);

  it('never lets two nodes overlap', () => {
    const boxes = drawGraph(spec).nodes.map(box);
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) expect(rectsIntersect(a, b)).toBe(false);
    });
  });

  it('gives the same picture every time', () => {
    expect(drawGraph(structuredClone(spec))).toEqual(drawGraph(spec));
  });

  it('draws a graph with a single node', () => {
    const { extent } = drawGraph(graph(layout, 'a', []));
    expect(extent.width).toBeGreaterThan(30);
    expect(Number.isFinite(extent.height)).toBe(true);
  });
});

describe('layered layout', () => {
  it('puts every child of a tree below its parent, and parents centered above', () => {
    const { nodes } = drawGraph(graph('layered', 'a b c d e f', TREE));
    const y = (label: string) => nodeNamed(nodes, label).center.y;
    const x = (label: string) => nodeNamed(nodes, label).center.x;
    for (const [parent, child] of TREE) expect(y(child)).toBeGreaterThan(y(parent));
    expect(x('b')).toBeCloseTo((x('d') + x('e')) / 2, 0);
    expect(x('a')).toBeCloseTo((x('b') + x('c')) / 2, 0);
  });

  it('copes with cycles', () => {
    const cycle: EdgeTuple[] = [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ];
    const { nodes, edges } = drawGraph(graph('layered', 'a b c', cycle, true));
    expect(new Set(nodes.map((node) => node.center.y)).size).toBe(3);
    expect(edges).toHaveLength(3);
  });
});

describe('grid layout', () => {
  it('finds the number of columns from the edges', () => {
    const twoRowsOfThree: EdgeTuple[] = [
      ['a', 'b'],
      ['b', 'c'],
      ['d', 'e'],
      ['e', 'f'],
      ['a', 'd'],
      ['b', 'e'],
      ['c', 'f'],
    ];
    const { nodes } = drawGraph(graph('grid', 'a b c d e f', twoRowsOfThree));
    expect(nodes.map((node) => node.center.y)).toEqual([0, 0, 0, 88, 88, 88]);
  });
});

describe('edges', () => {
  it('bend around a node that lies on the straight line', () => {
    const { nodes, edges } = drawGraph(
      graph(
        'layered',
        'a b c',
        [
          ['a', 'b'],
          ['b', 'c'],
          ['a', 'c'],
        ],
        true,
      ),
    );
    // In this DAG a, b and c end up in one column, and a → c has to pass b.
    const b = nodeNamed(nodes, 'b');
    expect(clearance(edges[2]!, b)).toBeGreaterThan(b.height / 2);
  });

  it('keeps opposite directions apart, each with its own arrowhead', () => {
    const { edges } = drawGraph(
      graph(
        'circle',
        'a b',
        [
          ['a', 'b', '3'],
          ['b', 'a', '5'],
        ],
        true,
      ),
    );
    const [there, back] = edges;
    const middle = (edge?: EdgeDrawing) => edge!.outline[6]!.y;
    expect(Math.abs(middle(there) - middle(back))).toBeGreaterThan(20);
    expect(edges.every((edge) => edge.arrowhead?.length === 3)).toBe(true);
    expect(rectsIntersect(there!.label!.box, back!.label!.box)).toBe(false);
  });

  it('ends at the outline of the node, so arrowheads stay visible', () => {
    const { nodes, edges } = drawGraph(graph('circle', 'a b', [['a', 'b']], true));
    const tip = edges[0]!.arrowhead![0]!;
    const b = nodeNamed(nodes, 'b');
    const distance = Math.hypot(tip.x - b.center.x, tip.y - b.center.y);
    expect(distance).toBeGreaterThanOrEqual(b.height / 2);
    expect(distance).toBeLessThan(b.height / 2 + 4);
  });

  it('draws several self-loops of one node as a single loop with all labels', () => {
    const { nodes, edges } = drawGraph(
      graph(
        'circle',
        'q',
        [
          ['q', 'q', '0'],
          ['q', 'q', '1'],
        ],
        true,
      ),
    );
    expect(edges).toHaveLength(1);
    expect(edges[0]!.label!.text).toBe('0, 1');
    expect(rectsIntersect(edges[0]!.label!.box, box(nodes[0]!))).toBe(false);
  });

  it('draws an undirected edge once when both ends list it', () => {
    const listed: EdgeTuple[] = [
      ['a', 'b'],
      ['b', 'a'],
    ];
    expect(drawGraph(graph('circle', 'a b', listed)).edges).toHaveLength(1);
    expect(drawGraph(graph('circle', 'a b', listed, true)).edges).toHaveLength(2);
  });

  it('keeps labels of crossing diagonals from covering each other', () => {
    const { edges } = drawGraph(
      graph('circle', 'a b c d', [
        ['a', 'c', '10'],
        ['b', 'd', '20'],
      ]),
    );
    expect(rectsIntersect(edges[0]!.label!.box, edges[1]!.label!.box)).toBe(false);
  });

  it('skips edges to nodes that do not exist', () => {
    expect(drawGraph(graph('circle', 'a b', [['a', 'z']])).edges).toEqual([]);
  });
});

it('includes everything it draws in the extent', () => {
  const spec = graph(
    'circle',
    'a b c',
    [
      ['a', 'a', 'loop'],
      ['a', 'b'],
      ['b', 'c'],
    ],
    true,
  );
  const { extent, edges } = drawGraph(spec);
  for (const { box: label } of edges.flatMap((edge) => edge.label ?? [])) {
    expect(label.x).toBeGreaterThanOrEqual(extent.x);
    expect(label.y).toBeGreaterThanOrEqual(extent.y);
  }
});

it('shows LaTeX subscripts in labels as plain text', () => {
  const { nodes } = drawGraph(graph('circle', '$v_1$ v_{12}', []));
  expect(nodes.map((node) => node.label)).toEqual(['v₁', 'v₁₂']);
});
