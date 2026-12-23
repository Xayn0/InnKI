/**
 * Reads the graph diagram of the blocks feature back from its SVG. Where the nodes go and how the
 * edges bend around them has been worked out there already.
 */
import type { Point, Rect } from '@/features/canvas/model/types';

export interface Diagram {
  /** Everything lies in here. */
  extent: Rect;
  fontSize: number;
  nodes: Array<{ box: Rect; label: string }>;
  edges: Array<{
    /** Start, two control points and end of a Bézier curve. */
    curve: [Point, Point, Point, Point];
    isDirected: boolean;
  }>;
  labels: Array<{ center: Point; text: string }>;
}

export function readDiagram(svg: Element): Diagram {
  const [x = 0, y = 0, width = 0, height = 0] = numbersIn(svg, 'viewBox');
  const texts = [...svg.querySelectorAll('text')];
  const nodes = [...svg.querySelectorAll('rect')].map((rect) => ({
    box: {
      x: numberIn(rect, 'x'),
      y: numberIn(rect, 'y'),
      width: numberIn(rect, 'width'),
      height: numberIn(rect, 'height'),
    },
    label: rect.nextElementSibling?.textContent ?? '',
  }));
  const edges = [...svg.querySelectorAll('path')].flatMap((path): Diagram['edges'] => {
    const [start, a, b, end] = pointsIn(path, 'd');
    if (!start || !a || !b || !end) return [];
    const arrowhead = path.nextElementSibling;
    // The path ends where the arrowhead begins, whose first point is the tip.
    const [tip] = arrowhead?.localName === 'polygon' ? pointsIn(arrowhead, 'points') : [];
    return [{ curve: [start, a, b, tip ?? end], isDirected: tip !== undefined }];
  });
  const labels = texts
    .filter((text) => text.previousElementSibling?.localName !== 'rect')
    .map((text) => ({
      center: { x: numberIn(text, 'x'), y: numberIn(text, 'y') },
      text: text.textContent,
    }));
  const fontSize = texts[0] ? numberIn(texts[0], 'font-size') : 0;
  return { extent: { x, y, width, height }, fontSize, nodes, edges, labels };
}

function numberIn(element: Element, attribute: string): number {
  return Number(element.getAttribute(attribute) ?? 0);
}

function numbersIn(element: Element, attribute: string): number[] {
  return element.getAttribute(attribute)?.split(' ').map(Number) ?? [];
}

/** The points in an attribute such as "M1,2 C3,4 5,6 7,8". */
function pointsIn(element: Element, attribute: string): Point[] {
  const pairs = element.getAttribute(attribute)?.matchAll(/(-?[\d.]+),(-?[\d.]+)/g) ?? [];
  return [...pairs].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
}
