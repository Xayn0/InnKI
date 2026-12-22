/** Turns a graph description into positions and paths. Deterministic and free of React. */
import { inflateRect, rectUnion } from '@/features/canvas/model/geometry';
import type { GraphSpec, Rect } from '@/features/canvas/model/types';
import { circleLayout } from './circleLayout';
import { forceLayout } from './forceLayout';
import { gridLayout } from './gridLayout';
import { nodeShape, plainLabel } from './labels';
import { layeredLayout } from './layeredLayout';
import { routeEdges } from './routeEdges';
import type { EdgeDrawing, GraphDrawing, GraphLayout, Link, PlacedNode } from './types';

/** Strategy: one layout function per layout name. */
const LAYOUTS: Record<GraphSpec['layout'], GraphLayout> = {
  circle: circleLayout,
  layered: layeredLayout,
  grid: gridLayout,
  force: forceLayout,
};

/** Room for line widths and rounding around the drawing. */
const MARGIN = 3;
const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };

const cache = new WeakMap<GraphSpec, GraphDrawing>();

/** Cached per spec, because measuring a block and rendering it both need the drawing. */
export function drawGraph(spec: GraphSpec): GraphDrawing {
  const known = cache.get(spec);
  if (known) return known;
  const drawing = computeDrawing(spec);
  cache.set(spec, drawing);
  return drawing;
}

function computeDrawing(spec: GraphSpec): GraphDrawing {
  if (spec.nodes.length === 0) return { extent: EMPTY, nodes: [], edges: [] };
  const shapes = spec.nodes.map((node) => nodeShape(node.label));
  const links = toLinks(spec);
  const centers = LAYOUTS[spec.layout]({ nodes: shapes, links, directed: spec.directed });
  // A layout returns one center per node.
  const nodes = shapes.map((shape, index) => ({ ...shape, center: centers[index]! }));
  const edges = routeEdges(nodes, links, spec.directed);
  return { extent: extentOf(nodes, edges), nodes, edges };
}

/** Edges as node indices. Edges to unknown nodes are dropped. */
function toLinks({ nodes, edges, directed }: GraphSpec): Link[] {
  const indexOf = new Map(nodes.map((node, index) => [node.id, index]));
  const links = edges.flatMap((edge): Link[] => {
    const from = indexOf.get(edge.from);
    const to = indexOf.get(edge.to);
    if (from === undefined || to === undefined) return [];
    return [{ from, to, label: edge.label && plainLabel(edge.label) }];
  });
  return directed ? links : links.filter((link, index) => !isMirrored(link, links.slice(0, index)));
}

/** Adjacency lists name every undirected edge twice, once from each end. */
function isMirrored(link: Link, earlier: readonly Link[]): boolean {
  return earlier.some(
    (other) =>
      other.from === link.to &&
      other.to === link.from &&
      other.from !== other.to &&
      other.label === link.label,
  );
}

function extentOf(nodes: readonly PlacedNode[], edges: readonly EdgeDrawing[]): Rect {
  const nodeBoxes = nodes.map(({ center, width, height }): Rect => {
    return { x: center.x - width / 2, y: center.y - height / 2, width, height };
  });
  const edgeBoxes = edges.flatMap((edge): Rect[] => [
    ...[...edge.outline, ...(edge.arrowhead ?? [])].map(({ x, y }) => ({
      x,
      y,
      width: 0,
      height: 0,
    })),
    ...(edge.label ? [edge.label.box] : []),
  ]);
  return inflateRect(rectUnion([...nodeBoxes, ...edgeBoxes]) ?? EMPTY, MARGIN);
}
