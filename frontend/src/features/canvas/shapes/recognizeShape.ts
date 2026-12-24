/**
 * Pure geometric recognizer for draw-and-hold: turns a single rough stroke into a clean line,
 * arrow, rectangle, triangle or ellipse when the match is unambiguous, or null otherwise.
 *
 * Conservative by design: every letter, digit, mathematical sign and ambiguous doodle must return
 * null so handwriting is never altered by accident. Minimum sizes are checked in screen pixels
 * (via `zoom`) so recognition behaves the same from 15% to 800% zoom.
 */
import { distance, distanceToSegment } from '../model/geometry';
import type { Point } from '../model/types';
import {
  AXIS_SNAP_RAD,
  centroid,
  convexHull,
  ellipseDistance,
  extractPoints,
  fitLine,
  intersectLines,
  LINE_SNAP_RAD,
  median,
  normalizeAngle,
  pathLength,
  rectangleCorners,
  REGULAR_SNAP_RATIO,
  resample,
  signedArea,
  snapAngle,
  snapEndToAxis,
  windingAngle,
} from './geometry';
import type { CleanShape } from './types';

/* Screen-pixel size gates: clearly larger than a handwritten letter at any zoom. */
const MIN_STROKE_DIAG_PX = 54;
const MIN_LINE_LENGTH_PX = 75;
const MIN_ARROW_SHAFT_PX = 65;
const MIN_CLOSED_MAX_PX = 56;
const MIN_CLOSED_MIN_PX = 24;
const MIN_CLOSED_DIAG_PX = 62;
const MIN_CLOSED_PATH_PX = 150;
const MIN_TRIANGLE_SIDE_PX = 22;

const RESAMPLE_COUNT = 64;

/** Straightness limits for lines and arrow shafts. */
const LINE_MAX_LENGTH_RATIO = 1.07;
const LINE_MAX_DEV_RATIO = 0.055;
const LINE_MAX_DEV_PX = 24;
const LINE_MAX_RMS_RATIO = 0.03;
/** Rejects smooth one-sided bows such as tall parentheses "(" or ")". */
const LINE_MAX_BOW_RATIO = 0.028;

/** Closed loop validity limits. */
const MAX_CLOSE_GAP_RATIO = 0.24;
const MAX_OVERSHOOT_GAP_RATIO = 0.16;
const MAX_OVERSHOOT_SHARE = 0.22;
/** Trimmed overshoot points must stay close to the loop (rejects letter tails like a, d, g, q). */
const MAX_OVERSHOOT_STRAY_RATIO = 0.08;
const MIN_ISOPERIMETRIC = 0.28;
const MIN_CONVEXITY = 0.85;
const MIN_WINDING = 0.82 * 2 * Math.PI;
const MAX_WINDING = 1.25 * 2 * Math.PI;

/** Unified fit-error limits, normalized by sqrt(loopArea). */
const MAX_ELLIPSE_RMS = 0.058;
const MAX_ELLIPSE_MAX = 0.13;
const MAX_POLY_RMS = 0.068;
const MAX_POLY_MAX = 0.16;
const MAX_AREA_ERROR = 0.18;
const MIN_ELLIPSE_ASPECT = 0.22;
const MIN_EDGE_COVERAGE = 0.55;
const MAX_RECT_CORNER_DIST = 0.155;
const MAX_TRI_CORNER_DIST = 0.2;
const MIN_TRI_ANGLE_RAD = (18 * Math.PI) / 180;
const MAX_TRI_ANGLE_RAD = (145 * Math.PI) / 180;

interface Candidate {
  shape: CleanShape;
  rms: number;
  max: number;
}

/** Recognizes a rough stroke (flat `[x, y, pressure, ...]` in world units) at the current zoom. */
export function recognizeShape(points: readonly number[], zoom: number): CleanShape | null {
  if (!(zoom > 0) || points.length < 6) return null;
  const raw = extractPoints(points, Math.max(0.5 / zoom, 1e-4));
  if (raw.length < 2) return null;

  const box = boundsOf(raw);
  const diag = Math.hypot(box.width, box.height);
  if (diag * zoom < MIN_STROKE_DIAG_PX) return null;

  const length = pathLength(raw);
  const uniform = resample(raw, RESAMPLE_COUNT);

  const line = tryLine(raw, uniform, zoom);
  if (line) return line;

  const arrow = tryArrow(raw, zoom);
  if (arrow) return arrow;

  return tryClosedShape(raw, uniform, box, diag, length, zoom);
}

/* ------------------------------------------- Line --------------------------------------------- */

function tryLine(
  raw: readonly Point[],
  uniform: readonly Point[],
  zoom: number,
): CleanShape | null {
  const from = raw[0]!;
  const to = raw.at(-1)!;
  const chord = distance(from, to);
  if (chord * zoom < MIN_LINE_LENGTH_PX) return null;
  // Measure path length on a coarser resample so pen micro-jitter does not reject straight lines.
  const coarseLength = pathLength(resample(raw, 16));
  if (coarseLength / chord > LINE_MAX_LENGTH_RATIO) return null;
  if (!isStraightSegment(uniform, from, to, chord, zoom, false)) return null;
  return { kind: 'line', from, to: snapEndToAxis(from, to, LINE_SNAP_RAD) };
}

function isStraightSegment(
  samples: readonly Point[],
  from: Point,
  to: Point,
  chord: number,
  zoom: number,
  forShaft: boolean,
): boolean {
  const ux = (to.x - from.x) / chord;
  const uy = (to.y - from.y) / chord;
  const maxDevLimit = forShaft ? 0.065 : LINE_MAX_DEV_RATIO;
  const maxRmsLimit = forShaft ? 0.038 : LINE_MAX_RMS_RATIO;
  const maxBowLimit = forShaft ? 0.038 : LINE_MAX_BOW_RATIO;
  const backtrackLimit = forShaft ? 0.06 : 0.05;

  let maxDev = 0;
  let sumSq = 0;
  let sumSigned = 0;
  let furthestAlong = -0.04;
  for (const p of samples) {
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    const along = (dx * ux + dy * uy) / chord;
    if (along < -0.05 || along > 1.05 || along < furthestAlong - backtrackLimit) return false;
    if (along > furthestAlong) furthestAlong = along;
    const signed = -dx * uy + dy * ux;
    const abs = Math.abs(signed);
    if (abs > maxDev) maxDev = abs;
    sumSq += signed * signed;
    sumSigned += signed;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const meanBow = Math.abs(sumSigned / samples.length);
  const maxDevPxCap = Math.max(LINE_MAX_DEV_PX, 0.04 * chord * zoom);
  return (
    maxDev / chord <= maxDevLimit &&
    maxDev * zoom <= maxDevPxCap &&
    rms / chord <= maxRmsLimit &&
    meanBow / chord <= maxBowLimit
  );
}

/* ------------------------------------------- Arrow -------------------------------------------- */

/**
 * Recognizes a single-stroke arrow: a straight shaft to the tip, followed by two backward-angled
 * wings on opposite sides of the shaft (either backtracked V-head or closed triangular head).
 */
function tryArrow(raw: readonly Point[], zoom: number): CleanShape | null {
  if (raw.length < 5) return null;
  const tail = raw[0]!;
  let maxDist = 0;
  for (let i = 1; i < raw.length; i += 1) {
    const d = distance(tail, raw[i]!);
    if (d > maxDist) maxDist = d;
  }
  if (maxDist * zoom < MIN_ARROW_SHAFT_PX) return null;

  // Pick the FIRST peak reaching near maxDist: in a backtracked V-head, retracing to the tip can
  // overshoot the first tip by a couple pixels and must not pull the first wing into the shaft.
  const dropTol = Math.min(0.06 * maxDist, Math.max(6 / zoom, 0.015 * maxDist));
  let tipIdx = 0;
  let shaftLen = 0;
  for (let i = 1; i < raw.length; i += 1) {
    const d = distance(tail, raw[i]!);
    if (d > shaftLen) {
      shaftLen = d;
      tipIdx = i;
    } else if (shaftLen >= 0.94 * maxDist && d < shaftLen - dropTol) {
      break;
    }
  }
  if (tipIdx < 1 || tipIdx >= raw.length - 2) return null;
  if (shaftLen * zoom < MIN_ARROW_SHAFT_PX) return null;

  const tip = raw[tipIdx]!;
  const shaft = raw.slice(0, tipIdx + 1);
  if (pathLength(resample(shaft, 16)) / shaftLen > 1.09) return null;
  if (!isStraightSegment(resample(shaft, 32), tail, tip, shaftLen, zoom, true)) return null;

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
  const minSide = Math.max(4 / zoom, Math.min(0.035 * shaftLen, 6 / zoom));
  if (posSide < minSide || negSide < minSide) return null;
  if (Math.min(posSide, negSide) / Math.max(posSide, negSide) < 0.42) return null;
  if (pos.back <= 0 || neg.back <= 0) return null;

  const anglePos = Math.atan2(posSide, pos.back);
  const angleNeg = Math.atan2(negSide, neg.back);
  const minBarb = (12 * Math.PI) / 180;
  const maxBarb = (68 * Math.PI) / 180;
  if (anglePos < minBarb || anglePos > maxBarb || angleNeg < minBarb || angleNeg > maxBarb) {
    return null;
  }

  const lenPos = Math.hypot(pos.back, posSide);
  const lenNeg = Math.hypot(neg.back, negSide);
  const maxWing = Math.max(lenPos, lenNeg);
  const minWingReq = Math.max(8 / zoom, Math.min(0.07 * shaftLen, 12 / zoom));
  if (Math.min(lenPos, lenNeg) < minWingReq || maxWing > 0.48 * shaftLen) return null;
  if (Math.min(lenPos, lenNeg) / maxWing < 0.45) return null;

  const maxBack = Math.max(pos.back, neg.back);
  const maxSide = Math.max(posSide, negSide);
  const segTol = Math.max(0.32 * maxWing, 6 / zoom);
  for (const p of head) {
    const dx = p.x - tip.x;
    const dy = p.y - tip.y;
    const back = -(dx * ux + dy * uy);
    const side = Math.abs(-dx * uy + dy * ux);
    if (back < -0.3 * maxWing - 4 / zoom || back > 1.35 * maxBack + 4 / zoom) return null;
    if (side > 1.25 * maxSide + 4 / zoom) return null;
    const dist = Math.min(
      distanceToSegment(p, tip, pos.point),
      distanceToSegment(p, tip, neg.point),
      distanceToSegment(p, pos.point, neg.point),
    );
    if (dist > segTol) return null;
  }
  if (pathLength(head) > 4.2 * (lenPos + lenNeg)) return null;

  const snappedTip = snapEndToAxis(tail, tip, LINE_SNAP_RAD);
  const finalLen = distance(tail, snappedTip);
  const avgWing = (lenPos + lenNeg) / 2;
  const headSize = Math.min(0.34 * finalLen, Math.max(0.06 * finalLen, avgWing));
  return { kind: 'arrow', from: tail, to: snappedTip, headSize };
}

/* --------------------------------------- Closed shapes ---------------------------------------- */

function tryClosedShape(
  raw: readonly Point[],
  uniform: readonly Point[],
  box: { width: number; height: number },
  diag: number,
  length: number,
  zoom: number,
): CleanShape | null {
  if (raw.length < 6) return null;
  const maxDimPx = Math.max(box.width, box.height) * zoom;
  const minDimPx = Math.min(box.width, box.height) * zoom;
  if (
    maxDimPx < MIN_CLOSED_MAX_PX ||
    minDimPx < MIN_CLOSED_MIN_PX ||
    diag * zoom < MIN_CLOSED_DIAG_PX ||
    length * zoom < MIN_CLOSED_PATH_PX
  ) {
    return null;
  }

  const loop = extractClosedLoop(uniform, diag);
  if (!loop) return null;

  const loopArea = Math.abs(signedArea(loop));
  if (loopArea <= 0) return null;
  const perimeter = pathLength(loop) + distance(loop[0]!, loop.at(-1)!);
  const iso = (4 * Math.PI * loopArea) / (perimeter * perimeter);
  if (iso < MIN_ISOPERIMETRIC) return null;

  const hull = convexHull(loop);
  const hullArea = Math.abs(signedArea(hull));
  if (hullArea <= 0 || loopArea / hullArea < MIN_CONVEXITY) return null;

  const center = centroid(loop);
  const winding = windingAngle(loop, center);
  const absWinding = Math.abs(winding);
  if (absWinding < MIN_WINDING || absWinding > MAX_WINDING) return null;
  if (!isAngularlyMonotonic(loop, center, Math.sign(winding))) return null;

  const scale = Math.sqrt(loopArea);
  const ellipse = fitEllipse(loop, loopArea, scale);
  const rectangle = fitRectangle(loop, hull, loopArea, scale);
  const triangle = fitTriangle(loop, hull, loopArea, scale, zoom);

  const polygon = pickBetter(rectangle, triangle);
  if (polygon && ellipse) {
    // Hand-drawn rectangles often have slightly rounded corners; prefer the polygon when it fits as well.
    return polygon.rms <= ellipse.rms * 1.12 ? polygon.shape : ellipse.shape;
  }
  return polygon?.shape ?? ellipse?.shape ?? null;
}

/** Extracts a clean closed loop, trimming small start/end overshoots and rejecting open strokes. */
function extractClosedLoop(uniform: readonly Point[], diag: number): Point[] | null {
  const n = uniform.length;
  const endGap = distance(uniform[0]!, uniform[n - 1]!);
  const best = closestClosure(uniform, diag);
  if (best && (endGap > MAX_CLOSE_GAP_RATIO * diag || best.gap < endGap * 0.6)) {
    const core = uniform.slice(best.start, best.end + 1);
    const trimmed = [...uniform.slice(0, best.start), ...uniform.slice(best.end + 1)];
    if (!overshootStaysOnLoop(trimmed, core, MAX_OVERSHOOT_STRAY_RATIO * diag)) return null;
    return resample(core, RESAMPLE_COUNT);
  }
  if (endGap <= MAX_CLOSE_GAP_RATIO * diag) return uniform.slice();
  return null;
}

/** A real shape overshoot traces along the loop itself; a letter's stem or tail strays away. */
function overshootStaysOnLoop(
  trimmed: readonly Point[],
  loop: readonly Point[],
  maxDist: number,
): boolean {
  for (const p of trimmed) {
    let nearest = Infinity;
    for (let i = 0; i < loop.length; i += 1) {
      const d = distance(p, loop[i]!);
      if (d < nearest) nearest = d;
    }
    if (nearest > maxDist) return false;
  }
  return true;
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
    for (let j = minEnd; j < n; j += 1) {
      const trimmedShare = (i + (n - 1 - j)) / (n - 1);
      if (trimmedShare > MAX_OVERSHOOT_SHARE) continue;
      const gap = distance(uniform[i]!, uniform[j]!);
      if (gap <= MAX_OVERSHOOT_GAP_RATIO * diag && (!best || gap < best.gap)) {
        best = { start: i, end: j, gap };
      }
    }
  }
  return best;
}

/** Rejects loops that double back significantly around their centroid (such as figure-8s). */
function isAngularlyMonotonic(loop: readonly Point[], center: Point, sign: number): boolean {
  // Check on a coarse loop so per-sample jitter near a flat edge does not count as reversing.
  const coarse = resample(loop, 20);
  let reverseTotal = 0;
  for (let i = 0; i < coarse.length; i += 1) {
    const a = coarse[i]!;
    const b = coarse[(i + 1) % coarse.length]!;
    const step = normalizeAngle(
      Math.atan2(b.y - center.y, b.x - center.x) - Math.atan2(a.y - center.y, a.x - center.x),
    );
    if (step * sign < 0) reverseTotal += Math.abs(step);
  }
  return reverseTotal < (35 * Math.PI) / 180;
}

/* ----------------------------------------- Ellipse -------------------------------------------- */

function fitEllipse(loop: readonly Point[], loopArea: number, scale: number): Candidate | null {
  const c0 = centroid(loop);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of loop) {
    const dx = p.x - c0.x;
    const dy = p.y - c0.y;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  let rotation = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  rotation = snapAngle(rotation, Math.PI / 2, AXIS_SNAP_RAD);

  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of loop) {
    const u = p.x * cos + p.y * sin;
    const v = -p.x * sin + p.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const center: Point = {
    x: midU * cos - midV * sin,
    y: midU * sin + midV * cos,
  };
  let rx = (maxU - minU) / 2;
  let ry = (maxV - minV) / 2;
  if (rx <= 0 || ry <= 0) return null;

  // Normalize radii by the mean radial ratio so outward wobble does not inflate the fit.
  let radialSum = 0;
  for (const p of loop) {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    radialSum += Math.hypot((dx * cos + dy * sin) / rx, (-dx * sin + dy * cos) / ry);
  }
  const radialScale = radialSum / loop.length;
  rx *= radialScale;
  ry *= radialScale;

  if (Math.min(rx, ry) / Math.max(rx, ry) < MIN_ELLIPSE_ASPECT) return null;

  // Measure error against the raw fitted ellipse first, before snapping to circle.
  let sumSq = 0;
  let maxDist = 0;
  for (const p of loop) {
    const d = ellipseDistance(p, center, rx, ry, cos, sin);
    sumSq += d * d;
    if (d > maxDist) maxDist = d;
  }
  const rms = Math.sqrt(sumSq / loop.length) / scale;
  const max = maxDist / scale;
  const fitArea = Math.PI * rx * ry;
  if (
    rms > MAX_ELLIPSE_RMS ||
    max > MAX_ELLIPSE_MAX ||
    Math.abs(loopArea - fitArea) / fitArea > 0.16
  ) {
    return null;
  }

  // Snap near-circles to a true circle, and normalize 90° rotations cleanly.
  if (Math.min(rx, ry) / Math.max(rx, ry) >= REGULAR_SNAP_RATIO) {
    const r = (rx + ry) / 2;
    return { shape: { kind: 'ellipse', center, rx: r, ry: r, rotation: 0 }, rms, max };
  }
  const snappedRot = normalizeEllipseRotation(rotation, rx, ry);
  return {
    shape: {
      kind: 'ellipse',
      center,
      rx: snappedRot.rx,
      ry: snappedRot.ry,
      rotation: snappedRot.rotation,
    },
    rms,
    max,
  };
}

function normalizeEllipseRotation(
  rotation: number,
  rx: number,
  ry: number,
): { rx: number; ry: number; rotation: number } {
  const norm = normalizeAngle(rotation);
  if (Math.abs(norm - Math.PI / 2) < 1e-6 || Math.abs(norm + Math.PI / 2) < 1e-6) {
    return { rx: ry, ry: rx, rotation: 0 };
  }
  if (Math.abs(Math.abs(norm) - Math.PI) < 1e-6) {
    return { rx, ry, rotation: 0 };
  }
  return { rx, ry, rotation: norm };
}

/* ---------------------------------------- Rectangle ------------------------------------------- */

function fitRectangle(
  loop: readonly Point[],
  hull: readonly Point[],
  loopArea: number,
  scale: number,
): Candidate | null {
  const angles = [0];
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    angles.push(Math.atan2(b.y - a.y, b.x - a.x));
  }

  let bestFit: {
    angle: number;
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    rms: number;
  } | null = null;

  for (const angle of angles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of loop) {
      const u = p.x * cos + p.y * sin;
      const v = -p.x * sin + p.y * cos;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    let sumSq = 0;
    for (const p of loop) {
      const u = p.x * cos + p.y * sin;
      const v = -p.x * sin + p.y * cos;
      const d = Math.min(u - minU, maxU - u, v - minV, maxV - v);
      sumSq += d * d;
    }
    const rms = Math.sqrt(sumSq / loop.length);
    if (!bestFit || rms < bestFit.rms) {
      bestFit = { angle, minU, maxU, minV, maxV, rms };
    }
  }
  if (!bestFit) return null;

  const angle = snapAngle(bestFit.angle, Math.PI / 2, AXIS_SNAP_RAD);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const projected = loop.map((p) => ({ u: p.x * cos + p.y * sin, v: -p.x * sin + p.y * cos }));
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const { u, v } of projected) {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Refine each of the 4 sides by the median of points assigned to it, resisting single-bump wobble.
  const sides: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const { u, v } of projected) {
    const dists = [u - minU, maxU - u, v - minV, maxV - v];
    let nearest = 0;
    for (let s = 1; s < 4; s += 1) {
      if (dists[s]! < dists[nearest]!) nearest = s;
    }
    sides[nearest]!.push(nearest < 2 ? u : v);
  }
  if (sides.some((side) => side.length < 2)) return null;
  minU = median(sides[0]);
  maxU = median(sides[1]);
  minV = median(sides[2]);
  maxV = median(sides[3]);

  const width = maxU - minU;
  const height = maxV - minV;
  const minSide = Math.min(width, height);
  if (minSide <= 0) return null;

  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const center: Point = { x: midU * cos - midV * sin, y: midU * sin + midV * cos };
  const corners = rectangleCorners(center, width, height, angle);

  const error = polygonError(loop, corners, scale);
  const fitArea = width * height;
  if (
    error.rms > MAX_POLY_RMS ||
    error.max > MAX_POLY_MAX ||
    Math.abs(loopArea - fitArea) / fitArea > MAX_AREA_ERROR
  ) {
    return null;
  }
  if (!hasPolygonCoverage(loop, corners, Math.max(0.14 * scale, 0.16 * minSide))) return null;
  // Every corner must be visited closely (separates rectangles from circles and D-shapes).
  for (const corner of corners) {
    const nearest = Math.min(...loop.map((p) => distance(p, corner)));
    if (nearest > MAX_RECT_CORNER_DIST * minSide) return null;
  }

  const normalized = normalizeRectRotation(angle, width, height);
  let finalW = normalized.width;
  let finalH = normalized.height;
  if (Math.min(finalW, finalH) / Math.max(finalW, finalH) >= REGULAR_SNAP_RATIO) {
    const side = (finalW + finalH) / 2;
    finalW = side;
    finalH = side;
  }
  return {
    shape: {
      kind: 'rectangle',
      center,
      width: finalW,
      height: finalH,
      rotation: normalized.rotation,
    },
    rms: error.rms,
    max: error.max,
  };
}

function normalizeRectRotation(
  rotation: number,
  width: number,
  height: number,
): { width: number; height: number; rotation: number } {
  const norm = normalizeAngle(rotation);
  if (Math.abs(norm - Math.PI / 2) < 1e-6 || Math.abs(norm + Math.PI / 2) < 1e-6) {
    return { width: height, height: width, rotation: 0 };
  }
  if (Math.abs(Math.abs(norm) - Math.PI) < 1e-6) {
    return { width, height, rotation: 0 };
  }
  return { width, height, rotation: norm };
}

/* ----------------------------------------- Triangle ------------------------------------------- */

function fitTriangle(
  loop: readonly Point[],
  hull: readonly Point[],
  loopArea: number,
  scale: number,
  zoom: number,
): Candidate | null {
  if (hull.length < 3) return null;
  let bestVerts: [Point, Point, Point] | null = null;
  let bestArea = 0;
  const m = hull.length;
  for (let i = 0; i < m; i += 1) {
    for (let j = i + 1; j < m; j += 1) {
      for (let k = j + 1; k < m; k += 1) {
        const a = hull[i]!;
        const b = hull[j]!;
        const c = hull[k]!;
        const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
        if (area > bestArea) {
          bestArea = area;
          bestVerts = [a, b, c];
        }
      }
    }
  }
  if (!bestVerts || bestArea <= 0) return null;

  const refined = refineTriangleVertices(loop, bestVerts, scale);
  const [v0, v1, v2] = refined;
  const sides = [distance(v0, v1), distance(v1, v2), distance(v2, v0)];
  if (Math.min(...sides) * zoom < MIN_TRIANGLE_SIDE_PX) return null;

  // Reject needle-thin spikes.
  for (let i = 0; i < 3; i += 1) {
    const prev = refined[(i + 2) % 3]!;
    const curr = refined[i]!;
    const next = refined[(i + 1) % 3]!;
    const angle = interiorAngle(prev, curr, next);
    if (angle < MIN_TRI_ANGLE_RAD || angle > MAX_TRI_ANGLE_RAD) return null;
  }

  const error = polygonError(loop, refined, scale);
  const fitArea = Math.abs(signedArea(refined));
  if (
    fitArea <= 0 ||
    error.rms > MAX_POLY_RMS ||
    error.max > MAX_POLY_MAX ||
    Math.abs(loopArea - fitArea) / fitArea > MAX_AREA_ERROR
  ) {
    return null;
  }
  if (!hasPolygonCoverage(loop, refined, 0.16 * scale)) return null;
  for (let i = 0; i < 3; i += 1) {
    const corner = refined[i]!;
    const adjacentMin = Math.min(sides[i]!, sides[(i + 2) % 3]!);
    const nearest = Math.min(...loop.map((p) => distance(p, corner)));
    if (nearest > MAX_TRI_CORNER_DIST * adjacentMin) return null;
  }

  const snapped = snapTriangleEdges(refined);
  return { shape: { kind: 'triangle', vertices: snapped }, rms: error.rms, max: error.max };
}

/** Refines hull triangle vertices by fitting lines to the three sides and intersecting them. */
function refineTriangleVertices(
  loop: readonly Point[],
  initial: [Point, Point, Point],
  scale: number,
): [Point, Point, Point] {
  const buckets: [Point[], Point[], Point[]] = [[], [], []];
  for (const p of loop) {
    let bestEdge = 0;
    let bestDist = Infinity;
    for (let e = 0; e < 3; e += 1) {
      const d = distanceToSegment(p, initial[e]!, initial[(e + 1) % 3]!);
      if (d < bestDist) {
        bestDist = d;
        bestEdge = e;
      }
    }
    const a = initial[bestEdge]!;
    const b = initial[(bestEdge + 1) % 3]!;
    const edgeLen = distance(a, b);
    // Exclude rounded corners when fitting straight edge lines.
    if (distance(p, a) > 0.12 * edgeLen && distance(p, b) > 0.12 * edgeLen) {
      buckets[bestEdge]!.push(p);
    }
  }
  const lines = buckets.map(fitLine);
  const [l0, l1, l2] = lines;
  if (!l0 || !l1 || !l2) return initial;
  const intersections = [intersectLines(l2, l0), intersectLines(l0, l1), intersectLines(l1, l2)];
  const maxShift = 0.25 * scale;
  const result = initial.map((fallback, index) => {
    const candidate = intersections[index];
    return candidate && distance(candidate, fallback) <= maxShift ? candidate : fallback;
  });
  return [result[0]!, result[1]!, result[2]!];
}

/** Levels a triangle edge that is within LINE_SNAP_RAD of horizontal or vertical. */
function snapTriangleEdges(verts: [Point, Point, Point]): [Point, Point, Point] {
  const out: [Point, Point, Point] = [{ ...verts[0] }, { ...verts[1] }, { ...verts[2] }];
  for (let i = 0; i < 3; i += 1) {
    const a = out[i]!;
    const b = out[(i + 1) % 3]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    const angle = Math.atan2(dy, dx);
    const snapped = snapAngle(angle, Math.PI / 2, LINE_SNAP_RAD);
    if (snapped === angle) continue;
    if (Math.abs(Math.sin(snapped)) < 0.5) {
      const avgY = (a.y + b.y) / 2;
      a.y = avgY;
      b.y = avgY;
    } else {
      const avgX = (a.x + b.x) / 2;
      a.x = avgX;
      b.x = avgX;
    }
  }
  return out;
}

/* -------------------------------------- Shared helpers ---------------------------------------- */

function polygonError(
  loop: readonly Point[],
  vertices: readonly Point[],
  scale: number,
): { rms: number; max: number } {
  let sumSq = 0;
  let maxDist = 0;
  for (const p of loop) {
    let best = Infinity;
    for (let i = 0; i < vertices.length; i += 1) {
      const d = distanceToSegment(p, vertices[i]!, vertices[(i + 1) % vertices.length]!);
      if (d < best) best = d;
    }
    sumSq += best * best;
    if (best > maxDist) maxDist = best;
  }
  return { rms: Math.sqrt(sumSq / loop.length) / scale, max: maxDist / scale };
}

/** Ensures every polygon edge is actually traced along most of its length. */
function hasPolygonCoverage(
  loop: readonly Point[],
  vertices: readonly Point[],
  tolerance: number,
): boolean {
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return false;
    let minT = 1;
    let maxT = 0;
    for (const p of loop) {
      if (distanceToSegment(p, a, b) > tolerance) continue;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
    }
    if (maxT - minT < MIN_EDGE_COVERAGE) return false;
  }
  return true;
}

function interiorAngle(prev: Point, curr: Point, next: Point): number {
  const ax = prev.x - curr.x;
  const ay = prev.y - curr.y;
  const bx = next.x - curr.x;
  const by = next.y - curr.y;
  const denom = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (denom === 0) return 0;
  const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by) / denom));
  return Math.acos(cos);
}

function pickBetter(a: Candidate | null, b: Candidate | null): Candidate | null {
  if (!a) return b;
  if (!b) return a;
  return a.rms <= b.rms ? a : b;
}

function boundsOf(points: readonly Point[]): { width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { width: maxX - minX, height: maxY - minY };
}
