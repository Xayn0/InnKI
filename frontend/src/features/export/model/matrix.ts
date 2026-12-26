import type { Point } from '@/features/canvas';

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

export function shiftOrigin(matrix: Matrix, origin: Point): Matrix {
  const [a, b, c, d] = matrix;
  const { x: e, y: f } = applyMatrix(matrix, { x: -origin.x, y: -origin.y });
  return [a, b, c, d, e, f];
}

export function worldToPage(origin: Point, scale: number, left: number, top: number): Matrix {
  return [scale, 0, 0, -scale, left - origin.x * scale, top + origin.y * scale];
}
