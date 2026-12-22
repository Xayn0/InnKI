import type { Point, Rect, Size } from '@/features/canvas/model/types';

/** A node with its size, before and after it gets a position. Nodes are circles or, for long
 * labels, capsules: half circles joined by straight lines. */
export interface NodeShape extends Size {
  label: string;
}

/** `center` is the middle of the capsule. */
export interface PlacedNode extends NodeShape {
  center: Point;
}

/** An edge between two nodes, given as indices into the node list. */
export interface Link {
  from: number;
  to: number;
  label?: string;
}

export interface LayoutInput {
  nodes: readonly NodeShape[];
  links: readonly Link[];
  directed: boolean;
}

/** Returns the center of every node, in node order. The origin is arbitrary. */
export type GraphLayout = (input: LayoutInput) => Point[];

export interface EdgeLabel {
  text: string;
  /** The label is centered in this box. */
  box: Rect;
}

export interface EdgeDrawing {
  /** SVG path data. */
  path: string;
  /** Tip and two back corners of the arrowhead. Only on directed graphs. */
  arrowhead?: Point[];
  label?: EdgeLabel;
  /** Points along the edge, used to compute the extent of the drawing. */
  outline: Point[];
}

export interface GraphDrawing {
  /** Bounding box of everything drawn. */
  extent: Rect;
  nodes: PlacedNode[];
  edges: EdgeDrawing[];
}
