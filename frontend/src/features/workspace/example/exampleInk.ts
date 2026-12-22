/** The handwriting of the example draft: "S = {1, 2, 3}" and, below it, "P(S) = ?". */
import type { Point } from '@/features/canvas/model/types';

/** Each stroke as a few "x,y" points the pen passes through, in world units. */
const PEN_PATHS = [
  // S = {1, 2, 3}
  '32,10 24,2 12,3 4,12 8,23 20,29 31,37 31,49 20,57 7,55 0,47', // S
  '54,23 70,21 86,21', // =
  '55,37 71,35 87,36',
  '124,-4 115,0 113,12 113,20 105,27 113,34 114,46 116,57 126,61', // {
  '138,15 148,3 149,28 148,57', // 1
  '164,52 165,58 159,67', // ,
  '183,14 190,3 202,3 207,14 200,29 189,43 181,55 194,54 210,56', // 2
  '226,52 227,58 221,67', // ,
  '245,8 256,1 267,7 264,19 253,26 266,31 269,45 258,56 243,51', // 3
  '282,-4 292,0 293,12 293,21 302,27 293,34 293,46 290,57 281,62', // }

  // P(S) = ?
  '5,114 6,140 4,170', // P
  '2,118 18,111 31,119 27,135 6,142',
  '56,106 47,122 46,150 57,174', // (
  '94,122 87,115 77,117 72,125 79,134 90,139 95,149 86,160 72,156', // S
  '106,106 116,122 116,150 105,173', // )
  '140,134 156,132 171,133', // =
  '141,148 157,147 172,147',
  '196,122 204,111 217,112 221,123 213,134 208,142 208,150', // ?
  '207,165 208,167 209,166',
];

/** Points per curve segment; enough to look round at high zoom. */
const SAMPLES = 8;

export const EXAMPLE_STROKES: Point[][] = PEN_PATHS.map((path) => smooth(parse(path)));

function parse(path: string): Point[] {
  return path.split(' ').map((pair) => {
    const [x = 0, y = 0] = pair.split(',').map(Number);
    return { x, y };
  });
}

/** Rounds the corners with a Catmull-Rom spline, which passes through every given point. */
function smooth(points: Point[]): Point[] {
  const at = (index: number) =>
    points[Math.max(0, Math.min(points.length - 1, index))] ?? { x: 0, y: 0 };
  const segments = points.slice(1).flatMap((_, i) =>
    Array.from({ length: SAMPLES }, (__, step) => {
      const t = (step + 1) / SAMPLES;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      return { x: spline(a.x, b.x, c.x, d.x, t), y: spline(a.y, b.y, c.y, d.y, t) };
    }),
  );
  return [at(0), ...segments];
}

function spline(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
