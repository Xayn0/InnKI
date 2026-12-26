import type { Point } from '@/features/canvas/model/types';
import type { GraphLayout } from './types';

const ITERATIONS = 300;

const GAP = 64;

const GRAVITY = 0.04;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export const forceLayout: GraphLayout = ({ nodes, links }) => {
  const ideal = Math.max(...nodes.map((node) => node.width)) + GAP;
  const points = nodes.map((_, index) => {
    const radius = ideal * 0.6 * Math.sqrt(index + 0.5);
    return {
      x: radius * Math.cos(index * GOLDEN_ANGLE),
      y: radius * Math.sin(index * GOLDEN_ANGLE),
    };
  });

  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    const forces = points.map(({ x, y }) => ({ x: -x * GRAVITY, y: -y * GRAVITY }));
    forEachPair(points, (i, j, dx, dy, distance) => {
      const push = ideal ** 2 / distance ** 2;
      addOpposite(forces, i, j, dx * push, dy * push);
    });
    for (const { from, to } of links) {
      const a = points[from];
      const b = points[to];
      if (from === to || !a || !b) continue;
      const pull = Math.hypot(a.x - b.x, a.y - b.y) / ideal;
      addOpposite(forces, from, to, (b.x - a.x) * pull, (b.y - a.y) * pull);
    }

    const maxStep = ideal * 0.5 * (1 - iteration / ITERATIONS);
    points.forEach((point, index) => {
      const force = forces[index]!;
      const length = Math.hypot(force.x, force.y) || 1;
      const step = Math.min(length, maxStep) / length;
      point.x += force.x * step;
      point.y += force.y * step;
    });
  }
  separate(points, ideal * 0.75);
  return points;
};

function separate(points: Point[], minimum: number): void {
  for (let round = 0; round < 50; round++) {
    let moved = false;
    forEachPair(points, (i, j, dx, dy, distance) => {
      if (distance >= minimum) return;
      moved = true;
      const push = (minimum - distance) / 2 / distance;
      addOpposite(points, i, j, dx * push, dy * push);
    });
    if (!moved) return;
  }
}

function forEachPair(
  points: readonly Point[],
  visit: (i: number, j: number, dx: number, dy: number, distance: number) => void,
): void {
  points.forEach((a, i) => {
    points.slice(0, i).forEach((b, j) => {
      const dx = a.x - b.x || 0.01;
      const dy = a.y - b.y;
      visit(i, j, dx, dy, Math.hypot(dx, dy));
    });
  });
}

function addOpposite(target: Point[], i: number, j: number, x: number, y: number): void {
  const a = target[i];
  const b = target[j];
  if (!a || !b) return;
  a.x += x;
  a.y += y;
  b.x -= x;
  b.y -= y;
}
