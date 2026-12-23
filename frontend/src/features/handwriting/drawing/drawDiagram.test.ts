import { describe, expect, it } from 'vitest';
import type { Point } from '@/features/canvas/model/types';
import { Hand } from '../pen/Hand';
import { drawDiagram } from './drawDiagram';
import { readDiagram, type Diagram } from './readDiagram';

const SIZE = 10;

/** Two nodes next to each other, 100 units apart, as GraphDiagram draws them. */
const SVG = `
  <svg viewBox="-20 -20 140 40">
    <path d="M18.0,0.0 C38.0,0.0 62.0,0.0 72.0,0.0" />
    <polygon points="82,0 72,-4.5 72,4.5" />
    <rect x="-18" y="-18" width="36" height="36" />
    <text x="0" y="0" font-size="15">a</text>
    <rect x="82" y="-18" width="36" height="36" />
    <text x="100" y="0" font-size="15">b</text>
    <text x="50" y="0" font-size="13">7</text>
  </svg>`;

function diagram(svg = SVG): Diagram {
  const container = document.createElement('div');
  container.innerHTML = svg;
  return readDiagram(container.firstElementChild!);
}

function draw(source: Diagram, maxWidth = 1000) {
  return drawDiagram(source, SIZE, maxWidth, new Hand('x'));
}

/** The farthest that the points are apart horizontally. */
function widthOf(points: readonly Point[]): number {
  const xs = points.map(({ x }) => x);
  return Math.max(...xs) - Math.min(...xs);
}

describe('readDiagram', () => {
  it('reads nodes, edges and labels', () => {
    expect(diagram()).toEqual({
      extent: { x: -20, y: -20, width: 140, height: 40 },
      fontSize: 15,
      nodes: [
        { box: { x: -18, y: -18, width: 36, height: 36 }, label: 'a' },
        { box: { x: 82, y: -18, width: 36, height: 36 }, label: 'b' },
      ],
      edges: [
        {
          // Up to the tip of the arrow.
          curve: [
            { x: 18, y: 0 },
            { x: 38, y: 0 },
            { x: 62, y: 0 },
            { x: 82, y: 0 },
          ],
          isDirected: true,
        },
      ],
      labels: [{ center: { x: 50, y: 0 }, text: '7' }],
    });
  });
});

describe('drawDiagram', () => {
  it('draws two loops with their letters, an edge that leaves room for its label, and an arrow', () => {
    const { lines } = draw({
      ...diagram(),
      nodes: diagram().nodes.map((n) => ({ ...n, label: '0' })),
    });
    // Per node a loop and a letter, two parts of the edge, the arrowhead, and two lines for "7".
    expect(lines).toHaveLength(4 + 2 + 1 + 2);
  });

  it('makes loops wide enough for long labels', () => {
    const { nodes } = diagram();
    const named = nodes.map((node) => ({ ...node, label: 'a long label' }));
    const [short, long] = [draw(diagram()), draw({ ...diagram(), nodes: named })];
    expect(widthOf(long.lines[0]!.points)).toBeGreaterThan(2 * widthOf(short.lines[0]!.points));
  });

  it('gets smaller when there is less room', () => {
    expect(draw(diagram()).width).toBeGreaterThan(60);
    expect(draw(diagram(), 50).width).toBeCloseTo(50);
  });

  it('draws nothing for an empty graph', () => {
    expect(draw(diagram('<svg viewBox="0 0 0 0"></svg>')).lines).toEqual([]);
  });
});
