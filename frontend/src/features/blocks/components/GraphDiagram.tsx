import type { GraphSpec } from '@/features/canvas/model/types';
import { drawGraph } from '../graph/drawGraph';
import { EDGE_FONT_SIZE, NODE_FONT_SIZE } from '../graph/labels';
import type { EdgeDrawing, PlacedNode } from '../graph/types';

/** Node-link diagram. Drawn at its natural size and scaled down when the block is narrower. */
export function GraphDiagram({ graph }: { graph: GraphSpec }) {
  const { extent, nodes, edges } = drawGraph(graph);
  return (
    <svg
      role="img"
      aria-label={`Graph with ${nodes.length} nodes and ${edges.length} edges`}
      viewBox={`${extent.x} ${extent.y} ${extent.width} ${extent.height}`}
      width={extent.width}
      height={extent.height}
      className="mx-auto h-auto max-w-full"
    >
      {/* Drawings never change in place, so the index identifies an edge or a node. */}
      {edges.map((edge, index) => (
        <EdgeLine key={index} edge={edge} />
      ))}
      {nodes.map((node, index) => (
        <NodeCapsule key={index} node={node} />
      ))}
      {edges.map((edge, index) => (
        <EdgeText key={index} edge={edge} />
      ))}
    </svg>
  );
}

function EdgeLine({ edge }: { edge: EdgeDrawing }) {
  return (
    <>
      <path d={edge.path} className="fill-none stroke-fg-muted" strokeWidth={1.5} />
      {edge.arrowhead && (
        <polygon
          points={edge.arrowhead.map(({ x, y }) => `${x},${y}`).join(' ')}
          className="fill-fg-muted"
        />
      )}
    </>
  );
}

function NodeCapsule({ node: { center, width, height, label } }: { node: PlacedNode }) {
  return (
    <>
      <rect
        x={center.x - width / 2}
        y={center.y - height / 2}
        width={width}
        height={height}
        rx={height / 2}
        className="fill-paper stroke-fg"
        strokeWidth={1.5}
      />
      <text
        x={center.x}
        y={center.y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={NODE_FONT_SIZE}
        className="fill-fg"
      >
        {label}
      </text>
    </>
  );
}

function EdgeText({ edge: { label } }: { edge: EdgeDrawing }) {
  if (!label) return null;
  const { box, text } = label;
  return (
    <text
      x={box.x + box.width / 2}
      y={box.y + box.height / 2}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={EDGE_FONT_SIZE}
      // A paper-colored outline behind the letters interrupts the line, as on a hand drawing.
      strokeWidth={5}
      strokeLinejoin="round"
      paintOrder="stroke"
      className="fill-fg stroke-paper font-medium"
    >
      {text}
    </text>
  );
}
