/** Recognized geometric shapes for draw-and-hold, and the anchor used to adjust one by dragging. */
import type { Point } from '../model/types';

export type CleanShape =
  | { kind: 'line'; from: Point; to: Point }
  | { kind: 'arrow'; from: Point; to: Point; headSize: number }
  | { kind: 'rectangle'; center: Point; width: number; height: number; rotation: number }
  | { kind: 'triangle'; vertices: [Point, Point, Point] }
  | { kind: 'ellipse'; center: Point; rx: number; ry: number; rotation: number };

export interface SnappedShape {
  /** Shape as first recognized when the pen came to rest. */
  initial: CleanShape;
  /** World position where the pen rested when the shape snapped. */
  holdPoint: Point;
}
