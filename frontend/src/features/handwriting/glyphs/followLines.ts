/** Turns lines of pixels into paths that a pen could take. */
import type { Point } from '@/features/canvas/model/types';
import type { Bitmap } from './thin';

/** Shorter lines that hang on another one are leftovers of the thinning. */
const SHORTEST_BRANCH = 5;
/** How far back the direction of a line is measured. */
const MEMORY = 6;
/** How many pixels a crossing may be wide. */
const CROSSING = 4;

/** Paths through all pixels. Where two lines cross, each goes straight on. */
export function followLines({ width, pixels }: Bitmap): Point[][] {
  /** Pixels that are not on a path yet, by their index. */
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
    // The other line has taken the pixels in the middle of a crossing. This one goes on behind it.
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
  // Lines with loose ends come first. What remains are branches and closed loops.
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
