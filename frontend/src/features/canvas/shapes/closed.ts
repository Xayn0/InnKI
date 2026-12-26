import { distance } from '../model/geometry';
import type { Point } from '../model/types';
import {
  centroid,
  convexHull,
  forEachEdge,
  normalizeAngle,
  projectBounds,
  resample,
  signedArea,
} from './geometry';

const MIN_SPAN_PX = 56;
const MIN_THICKNESS_PX = 24;

const MAX_CLOSE_GAP = 0.24;

const MAX_OVERSHOOT_SHARE = 0.22;

const MAX_OVERSHOOT_STRAY = 0.08;

const MIN_CONVEXITY = 0.85;

export interface ClosedLoop {
  loop: Point[];
  hull: Point[];

  scale: number;
}

export function extractLoop(
  raw: readonly Point[],
  uniform: readonly Point[],
  zoom: number,
): ClosedLoop | null {
  if (raw.length < 6) return null;
  const { minU, maxU, minV, maxV } = projectBounds(raw, 0);
  const width = maxU - minU;
  const height = maxV - minV;
  if (Math.max(width, height) * zoom < MIN_SPAN_PX) return null;
  if (Math.min(width, height) * zoom < MIN_THICKNESS_PX) return null;

  const loop = closeLoop(uniform, Math.hypot(width, height));
  if (!loop) return null;

  const area = Math.abs(signedArea(loop));
  if (area <= 0) return null;

  const hull = convexHull(loop);
  const hullArea = Math.abs(signedArea(hull));
  if (hullArea <= 0 || area / hullArea < MIN_CONVEXITY) return null;

  if (Math.abs(windingTurns(loop, centroid(loop))) !== 1) return null;

  return { loop, hull, scale: Math.sqrt(area) };
}

function closeLoop(uniform: readonly Point[], diag: number): Point[] | null {
  const first = uniform[0];
  const last = uniform.at(-1);
  if (!first || !last) return null;
  const endGap = distance(first, last);
  const best = closestClosure(uniform, diag);
  if (best && (endGap > MAX_CLOSE_GAP * diag || best.gap < endGap * 0.6)) {
    const core = uniform.slice(best.start, best.end + 1);
    const trimmed = [...uniform.slice(0, best.start), ...uniform.slice(best.end + 1)];
    if (!staysNearLoop(trimmed, core, MAX_OVERSHOOT_STRAY * diag)) return null;
    return resample(core, uniform.length);
  }
  return endGap <= MAX_CLOSE_GAP * diag ? uniform.slice() : null;
}

function closestClosure(
  uniform: readonly Point[],
  diag: number,
): { start: number; end: number; gap: number } | null {
  const n = uniform.length;
  const maxStart = Math.floor(n * MAX_OVERSHOOT_SHARE);
  const minEnd = Math.ceil(n * (1 - MAX_OVERSHOOT_SHARE));
  let best: { start: number; end: number; gap: number } | null = null;
  for (let i = 0; i <= maxStart; i += 1) {
    const a = uniform[i];
    if (!a) continue;
    for (let j = minEnd; j < n; j += 1) {
      if ((i + (n - 1 - j)) / (n - 1) > MAX_OVERSHOOT_SHARE) continue;
      const b = uniform[j];
      if (!b) continue;
      const gap = distance(a, b);
      if (gap <= MAX_CLOSE_GAP * diag && (!best || gap < best.gap)) {
        best = { start: i, end: j, gap };
      }
    }
  }
  return best;
}

function staysNearLoop(
  trimmed: readonly Point[],
  loop: readonly Point[],
  maxDist: number,
): boolean {
  return trimmed.every((p) => loop.some((q) => distance(p, q) <= maxDist));
}

function windingTurns(loop: readonly Point[], center: Point): number {
  let total = 0;
  forEachEdge(loop, (a, b) => {
    total += normalizeAngle(
      Math.atan2(b.y - center.y, b.x - center.x) - Math.atan2(a.y - center.y, a.x - center.x),
    );
  });
  return Math.round(total / (2 * Math.PI));
}
