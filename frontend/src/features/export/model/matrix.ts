/** Affine transforms in the order of PDF and canvas: [a b c d e f]. Pure. */
import type { Point } from '@/features/canvas';

/** Maps (x, y) to (a·x + c·y + e, b·x + d·y + f). */
export type Matrix = [number, number, number, number, number, number];

export function applyMatrix([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

export function invertMatrix([a, b, c, d, e, f]: Matrix): Matrix {
  const determinant = a * d - b * c;
  return [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant,
  ];
}

/** The same transform for coordinates that are measured from the point `origin`. */
export function shiftOrigin(matrix: Matrix, origin: Point): Matrix {
  const [a, b, c, d] = matrix;
  const { x: e, y: f } = applyMatrix(matrix, { x: -origin.x, y: -origin.y });
  return [a, b, c, d, e, f];
}

/**
 * From world coordinates, which grow downwards, to a PDF page, which grows upwards. The world point
 * `origin` lands at `left` points from the left and `top` points from the bottom of the page.
 */
export function worldToPage(origin: Point, scale: number, left: number, top: number): Matrix {
  return [scale, 0, 0, -scale, left - origin.x * scale, top + origin.y * scale];
}
