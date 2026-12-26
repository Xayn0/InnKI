import type { Point, Rect, Size } from '@/features/canvas/model/types';

export interface NodeShape extends Size {
  label: string;
}

export interface PlacedNode extends NodeShape {
  center: Point;
}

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

export type GraphLayout = (input: LayoutInput) => Point[];

export interface EdgeLabel {
  text: string;

  box: Rect;
}

export interface EdgeDrawing {
  path: string;

  arrowhead?: Point[];
  label?: EdgeLabel;

  outline: Point[];
}

export interface GraphDrawing {
  extent: Rect;
  nodes: PlacedNode[];
  edges: EdgeDrawing[];
}
