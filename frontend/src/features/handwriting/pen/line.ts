import type { InkColor, InkTool, Point } from '@/features/canvas/model/types';

export interface PenPoint extends Point {
  corner?: boolean;
}

export interface PenLine {
  points: PenPoint[];

  firm?: boolean;

  color?: InkColor;

  strokeWidth?: number;

  opacity?: number;

  tool?: InkTool;
}

export function mapLine(
  { points, firm, color, strokeWidth, opacity, tool }: PenLine,
  map: (point: Point) => Point,
): PenLine {
  return {
    points: points.map((point) => {
      const { x, y } = map(point);
      return { x, y, corner: point.corner };
    }),
    firm,
    color,
    strokeWidth,
    opacity,
    tool,
  };
}
