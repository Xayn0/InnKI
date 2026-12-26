import { extractLoop } from './closed';
import { fitEllipse } from './ellipse';
import { pickBest } from './fit';
import { extractPoints, resample } from './geometry';
import { fitRectangle } from './rectangle';
import { recognizeArrow, recognizeLine } from './straight';
import { fitTriangle } from './triangle';
import type { CleanShape } from './types';

const RESAMPLE_COUNT = 64;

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
