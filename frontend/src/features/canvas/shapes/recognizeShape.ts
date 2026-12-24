/**
 * Pure geometric recognizer for draw-and-hold: turns a single rough stroke into a clean line,
 * arrow, rectangle, triangle or ellipse when the match is unambiguous, or null otherwise.
 *
 * Conservative by design: every letter, digit, mathematical sign and ambiguous doodle must return
 * null so handwriting is never altered by accident. Minimum sizes are checked in screen pixels
 * (via `zoom`) so recognition behaves the same from 15% to 800% zoom.
 */
import { extractLoop } from './closed';
import { fitEllipse } from './ellipse';
import { pickBest } from './fit';
import { extractPoints, resample } from './geometry';
import { fitRectangle } from './rectangle';
import { recognizeArrow, recognizeLine } from './straight';
import { fitTriangle } from './triangle';
import type { CleanShape } from './types';

const RESAMPLE_COUNT = 64;

/** Recognizes a rough stroke (flat `[x, y, pressure, ...]` in world units) at the current zoom. */
export function recognizeShape(points: readonly number[], zoom: number): CleanShape | null {
  if (!(zoom > 0) || points.length < 6) return null;
  const raw = extractPoints(points, Math.max(0.5 / zoom, 1e-4));
  if (raw.length < 2) return null;

  const uniform = resample(raw, RESAMPLE_COUNT);
  const straight = recognizeLine(raw, uniform, zoom) ?? recognizeArrow(raw, zoom);
  if (straight) return straight;

  const closed = extractLoop(raw, uniform, zoom);
  if (!closed) return null;

  return pickBest(
    fitEllipse(closed.loop, closed.scale),
    fitRectangle(closed.loop, closed.hull, closed.scale),
    fitTriangle(closed.loop, closed.hull, closed.scale),
  );
}
