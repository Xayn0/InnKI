/**
 * Recognizes straight single-stroke shapes: lines and arrows (either a backtracked V-head or a
 * closed triangular head). Both share the same straightness test.
 */
import { clamp } from '@/shared/lib/clamp';
import { distance, distanceToSegment } from '../model/geometry';
import type { Point } from '../model/types';
import { LINE_SNAP_RAD, pathLength, resample, snapEndToAxis } from './geometry';
import type { CleanShape } from './types';

/** Shorter straight strokes are often minus signs, dashes, short fraction bars or tall "1"s. */
const MIN_LINE_PX = 75;
/** Keeps single-stroke arrows larger than letters like "1" or "7". */
const MIN_ARROW_SHAFT_PX = 65;

/** Straightness limits as shares of chord length. */
const MAX_EXCESS_LENGTH = 0.07; // rejects small-amplitude zigzags along the chord
const MAX_DEV = 0.055; // rejects corners and hooks
const MAX_RMS = 0.03; // rejects smooth bows such as tall parentheses "(" or ")"
const MAX_BACKTRACK = 0.05; // rejects serifs and retraced strokes

/** How far distance from the tail must drop after the peak before the arrowhead begins. */
const TIP_DROP_PX = 6;
/** A peak must reach nearly the furthest point so a mid-shaft wobble is not mistaken for the tip. */
const TIP_PEAK_SHARE = 0.94;

/** Arrowhead barb geometry limits. */
const MIN_BARB_RAD = (12 * Math.PI) / 180; // narrower looks like a retraced line
const MAX_BARB_RAD = (68 * Math.PI) / 180; // wider looks like a T-bar
const MIN_BARB_PX = 8; // pen tremor at the tip must not count as a barb
const MAX_BARB_SHARE = 0.48; // huge wings belong to a polygon or doodle
const MIN_BARB_SYMMETRY = 0.45; // rejects half-arrows and hooked digits like "7"
/** Head samples must stay near the triangle formed by the tip and the two barb tips. */
const HEAD_FIT_TOL = 0.32;
/** A clean V or triangle head traces ~2x the sum of both barbs; scribbles trace far more. */
const MAX_HEAD_PATH = 4.2;

export function recognizeLine(
  raw: readonly Point[],
  uniform: readonly Point[],
  zoom: number,
): CleanShape | null {
  const from = raw[0];
  const to = raw.at(-1);
  if (!from || !to) return null;
  const chord = distance(from, to);
  if (chord * zoom < MIN_LINE_PX || !isStraight(raw, uniform, from, to, chord)) return null;
  return { kind: 'line', from, to: snapEndToAxis(from, to, LINE_SNAP_RAD) };
}

export function recognizeArrow(raw: readonly Point[], zoom: number): CleanShape | null {
  const tail = raw[0];
  if (!tail || raw.length < 5) return null;

  const peak = findArrowTip(raw, tail, zoom);
  if (!peak || peak.length * zoom < MIN_ARROW_SHAFT_PX) return null;

  const { index: tipIdx, point: tip, length: shaftLen } = peak;
  const shaft = raw.slice(0, tipIdx + 1);
  if (!isStraight(shaft, resample(shaft, 32), tail, tip, shaftLen)) return null;

  const head = raw.slice(tipIdx);
  const ux = (tip.x - tail.x) / shaftLen;
  const uy = (tip.y - tail.y) / shaftLen;

  let pos = { back: 0, side: 0, point: tip };
  let neg = { back: 0, side: 0, point: tip };
  for (const p of head) {
    const dx = p.x - tip.x;
    const dy = p.y - tip.y;
    const back = -(dx * ux + dy * uy);
    const side = -dx * uy + dy * ux;
    if (side > pos.side) pos = { back, side, point: p };
    if (side < neg.side) neg = { back, side, point: p };
  }

  const posSide = pos.side;
  const negSide = -neg.side;
  if (pos.back <= 0 || neg.back <= 0) return null;

  const anglePos = Math.atan2(posSide, pos.back);
  const angleNeg = Math.atan2(negSide, neg.back);
  if (
    anglePos < MIN_BARB_RAD ||
    anglePos > MAX_BARB_RAD ||
    angleNeg < MIN_BARB_RAD ||
    angleNeg > MAX_BARB_RAD
  ) {
    return null;
  }

  const lenPos = Math.hypot(pos.back, posSide);
  const lenNeg = Math.hypot(neg.back, negSide);
  const minWing = Math.min(lenPos, lenNeg);
  const maxWing = Math.max(lenPos, lenNeg);
  if (minWing < MIN_BARB_PX / zoom || maxWing > MAX_BARB_SHARE * shaftLen) return null;
  if (minWing / maxWing < MIN_BARB_SYMMETRY) return null;

  const tol = Math.max(HEAD_FIT_TOL * maxWing, 6 / zoom);
  const fitsHead = head.every(
    (p) =>
      Math.min(
        distanceToSegment(p, tip, pos.point),
        distanceToSegment(p, tip, neg.point),
        distanceToSegment(p, pos.point, neg.point),
      ) <= tol,
  );
  if (!fitsHead || pathLength(head) > MAX_HEAD_PATH * (lenPos + lenNeg)) return null;

  const snappedTip = snapEndToAxis(tail, tip, LINE_SNAP_RAD);
  const finalLen = distance(tail, snappedTip);
  const headSize = clamp((lenPos + lenNeg) / 2, 0.06 * finalLen, 0.34 * finalLen);
  return { kind: 'arrow', from: tail, to: snappedTip, headSize };
}

function isStraight(
  raw: readonly Point[],
  samples: readonly Point[],
  from: Point,
  to: Point,
  chord: number,
): boolean {
  // Coarse length ignores pen micro-jitter while still catching zigzags.
  if (pathLength(resample(raw, 16)) / chord > 1 + MAX_EXCESS_LENGTH) return false;

  const ux = (to.x - from.x) / chord;
  const uy = (to.y - from.y) / chord;
  let furthest = 0;
  let maxDev = 0;
  let sumSq = 0;
  for (const p of samples) {
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    const along = (dx * ux + dy * uy) / chord;
    if (along < furthest - MAX_BACKTRACK) return false;
    if (along > furthest) furthest = along;
    const perp = Math.abs(-dx * uy + dy * ux);
    if (perp > maxDev) maxDev = perp;
    sumSq += perp * perp;
  }
  return maxDev / chord <= MAX_DEV && Math.sqrt(sumSq / samples.length) / chord <= MAX_RMS;
}

/**
 * Finds the first peak reaching near the furthest point from `tail`: in a backtracked V-head,
 * retracing back to the tip can overshoot slightly and must not pull the first wing into the shaft.
 */
function findArrowTip(
  raw: readonly Point[],
  tail: Point,
  zoom: number,
): { index: number; point: Point; length: number } | null {
  let maxDist = 0;
  for (const p of raw) maxDist = Math.max(maxDist, distance(tail, p));
  if (maxDist === 0) return null;

  const drop = TIP_DROP_PX / zoom;
  let index = 0;
  let length = 0;
  let point = tail;
  for (let i = 1; i < raw.length; i += 1) {
    const p = raw[i];
    if (!p) continue;
    const d = distance(tail, p);
    if (d > length) {
      length = d;
      index = i;
      point = p;
    } else if (length >= TIP_PEAK_SHARE * maxDist && d < length - drop) {
      break;
    }
  }
  return index >= 1 && index < raw.length - 2 ? { index, point, length } : null;
}
