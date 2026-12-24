/** Fits an ellipse (snapping near-circles to circles and near-upright ovals to the axes). */
import type { Point } from '../model/types';
import { ellipseDistance, MAX_ELLIPSE_RMS, type Candidate } from './fit';
import {
  AXIS_SNAP_RAD,
  normalizeAxisRotation,
  principalAngle,
  projectBounds,
  snapAngle,
  snapRegular,
  unrotate,
} from './geometry';

/** Rejects ultra-flat loops that look like a retraced stroke or squashed cursive letter. */
const MIN_ELLIPSE_ASPECT = 0.22;

export function fitEllipse(loop: readonly Point[], scale: number): Candidate | null {
  const axis = principalAngle(loop);
  if (axis === null) return null;
  const rotation = snapAngle(axis, Math.PI / 2, AXIS_SNAP_RAD);
  const { minU, maxU, minV, maxV, cos, sin } = projectBounds(loop, rotation);

  const center = unrotate((minU + maxU) / 2, (minV + maxV) / 2, cos, sin);
  let rx = (maxU - minU) / 2;
  let ry = (maxV - minV) / 2;
  if (rx <= 0 || ry <= 0) return null;

  // Scale by the mean radial ratio so outward wobble does not inflate the fitted ellipse.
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

  let sumSq = 0;
  for (const p of loop) {
    const d = ellipseDistance(p, center, rx, ry, cos, sin);
    sumSq += d * d;
  }
  const rms = Math.sqrt(sumSq / loop.length) / scale;
  if (rms > MAX_ELLIPSE_RMS) return null;

  const [finalRx, finalRy] = snapRegular(rx, ry);
  if (finalRx === finalRy) {
    return { shape: { kind: 'ellipse', center, rx: finalRx, ry: finalRy, rotation: 0 }, rms };
  }
  const oriented = normalizeAxisRotation(rotation, finalRx, finalRy);
  return {
    shape: {
      kind: 'ellipse',
      center,
      rx: oriented.a,
      ry: oriented.b,
      rotation: oriented.rotation,
    },
    rms,
  };
}
