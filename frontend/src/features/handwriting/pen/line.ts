/** The path of the pen: what every glyph, table line and graph edge is made of. */
import type { InkColor, Point } from '@/features/canvas/model/types';

/** A point that the pen passes through, in a curve or, at a corner, with a sharp turn. */
export interface PenPoint extends Point {
  corner?: boolean;
}

/** Drawn without lifting the pen. */
export interface PenLine {
  points: PenPoint[];
  /** Written with more pressure, which is how bold text looks. */
  firm?: boolean;
  /** Optional stroke color override, e.g. from `\textcolor{...}{...}`. */
  color?: InkColor;
}

export function mapLine({ points, firm, color }: PenLine, map: (point: Point) => Point): PenLine {
  return {
    points: points.map((point) => {
      const { x, y } = map(point);
      return { x, y, corner: point.corner };
    }),
    firm,
    color,
  };
}
