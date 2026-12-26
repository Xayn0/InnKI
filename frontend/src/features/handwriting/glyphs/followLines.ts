import type { Point } from '@/features/canvas/model/types';
import type { Bitmap } from './thin';

const SHORTEST_BRANCH = 5;

const MEMORY = 6;

const CROSSING = 4;

export function followLines({ width, pixels }: Bitmap): Point[][] {
  const left = new Set<number>();
  pixels.forEach((pixel, index) => pixel && left.add(index));

  const around = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  const neighbors = (index: number) => around.map((offset) => index + offset);
  const toPoint = (index: number): Point => ({ x: index % width, y: Math.floor(index / width) });

  const findNext = (path: readonly number[], current: number): number | undefined => {
    const at = toPoint(current);
    const before = toPoint(path.at(-MEMORY) ?? path[0] ?? current);
    const direction = { x: at.x - before.x, y: at.y - before.y };
    const straightness = (index: number) => {
      const next = toPoint(index);
      return (next.x - at.x) * direction.x + (next.y - at.y) * direction.y;
    };
    const straightest = (candidates: readonly number[]) =>
      candidates
        .filter((index) => left.has(index))
        .toSorted((a, b) => straightness(b) - straightness(a))[0];

    const next = straightest(neighbors(current));
    const length = Math.hypot(direction.x, direction.y);
    if (next !== undefined || length === 0) return next;

    for (let step = 2; step <= CROSSING; step += 1) {
      const x = Math.round(at.x + (direction.x / length) * step);
      const y = Math.round(at.y + (direction.y / length) * step);
      const behind = straightest([y * width + x, ...neighbors(y * width + x)]);
      if (behind !== undefined && straightness(behind) > 0) return behind;
    }
    return undefined;
  };

  const follow = (start: number): number[] => {
    const path: number[] = [];
    for (let next: number | undefined = start; next !== undefined; next = findNext(path, next)) {
      left.delete(next);
      path.push(next);
    }
    return path;
  };

  const all = [...left];
  const ends = all.filter(
    (index) => neighbors(index).filter((other) => left.has(other)).length === 1,
  );
  const paths: Point[][] = [];

  for (const start of [...ends, ...all]) {
    if (!left.has(start)) continue;
    const joint = neighbors(start).find((index) => pixels[index] && !left.has(index));
    const path = follow(start);
    const isLong = path.length >= SHORTEST_BRANCH;
    if (joint !== undefined) {
      if (isLong) paths.push([joint, ...path].map(toPoint));
      continue;
    }
    const isClosed = isLong && neighbors(path.at(-1) ?? start).includes(start);
    paths.push((isClosed ? [...path, start] : path).map(toPoint));
  }
  return paths;
}
