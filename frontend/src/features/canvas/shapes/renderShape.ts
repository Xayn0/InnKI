/**
 * Turns a CleanShape into flat `[x, y, pressure, ...]` stroke samples with even pressure so it
 * renders through the existing stroke pipeline with sharp corners and uniform thickness. Pure.
 */
import { assertNever } from '@/shared/lib/assert';
import { distance } from '../model/geometry';
import type { Point } from '../model/types';
import { rectangleCorners } from './geometry';
import type { CleanShape } from './types';

/** Neutral pressure: with `simulatePressure: false`, perfect-freehand draws at exact `size`. */
export const SHAPE_PRESSURE = 0.5;

const ARROW_HEAD_ANGLE = (28 * Math.PI) / 180;
const ELLIPSE_STEPS = 72;
const MIN_EDGE_STEPS = 12;
const MAX_EDGE_STEPS = 48;

export function shapeToPoints(shape: CleanShape, strokeSize: number): number[] {
  const out: number[] = [];
  switch (shape.kind) {
    case 'line':
      pushSegment(out, shape.from, shape.to, strokeSize, true, false, false);
      return out;

    case 'arrow': {
      const len = distance(shape.from, shape.to);
      if (len < 1e-6) {
        pushPoint(out, shape.from);
        return out;
      }
      const ux = (shape.to.x - shape.from.x) / len;
      const uy = (shape.to.y - shape.from.y) / len;
      const cos = Math.cos(ARROW_HEAD_ANGLE);
      const sin = Math.sin(ARROW_HEAD_ANGLE);
      const head = shape.headSize;
      const wing1: Point = {
        x: shape.to.x - head * (ux * cos - uy * sin),
        y: shape.to.y - head * (uy * cos + ux * sin),
      };
      const wing2: Point = {
        x: shape.to.x - head * (ux * cos + uy * sin),
        y: shape.to.y - head * (uy * cos - ux * sin),
      };
      pushSegment(out, shape.from, shape.to, strokeSize, true, false, true);
      pushSegment(out, shape.to, wing1, strokeSize, false, true, true);
      pushSegment(out, wing1, shape.to, strokeSize, false, true, true);
      pushSegment(out, shape.to, wing2, strokeSize, false, true, false);
      return out;
    }

    case 'rectangle': {
      const corners = rectangleCorners(shape.center, shape.width, shape.height, shape.rotation);
      pushClosedPolygon(out, corners, strokeSize);
      return out;
    }

    case 'triangle':
      pushClosedPolygon(out, shape.vertices, strokeSize);
      return out;

    case 'ellipse': {
      const cos = Math.cos(shape.rotation);
      const sin = Math.sin(shape.rotation);
      // Two overlap steps past 2π let perfect-freehand's streamlining close the seam cleanly.
      for (let i = 0; i <= ELLIPSE_STEPS + 2; i += 1) {
        const angle = (2 * Math.PI * i) / ELLIPSE_STEPS;
        const lx = shape.rx * Math.cos(angle);
        const ly = shape.ry * Math.sin(angle);
        pushPoint(out, {
          x: shape.center.x + lx * cos - ly * sin,
          y: shape.center.y + lx * sin + ly * cos,
        });
      }
      return out;
    }

    default:
      return assertNever(shape);
  }
}

function pushClosedPolygon(out: number[], vertices: readonly Point[], strokeSize: number): void {
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    pushSegment(out, a, b, strokeSize, i === 0, true, true);
  }
}

/**
 * Samples a straight segment, placing closely spaced points near sharp corners so
 * perfect-freehand's streamlining settles into the exact vertex instead of rounding it off.
 */
function pushSegment(
  out: number[],
  a: Point,
  b: Point,
  strokeSize: number,
  includeStart: boolean,
  sharpStart: boolean,
  sharpEnd: boolean,
): void {
  const len = distance(a, b);
  if (len < 1e-6) {
    if (includeStart) pushPoint(out, a);
    return;
  }
  const steps = Math.max(
    MIN_EDGE_STEPS,
    Math.min(MAX_EDGE_STEPS, Math.ceil(len / Math.max(strokeSize * 1.5, len / MAX_EDGE_STEPS))),
  );
  const lerp = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  if (includeStart) pushPoint(out, a);
  if (sharpStart) {
    const tStart = Math.min(0.02, Math.max(0.002, (strokeSize * 0.2) / len));
    pushPoint(out, lerp(tStart));
  }
  for (let i = 1; i < steps; i += 1) {
    pushPoint(out, lerp(i / steps));
  }
  if (sharpEnd) {
    const tNear = 1 - Math.min(0.025, Math.max(0.004, (strokeSize * 0.35) / len));
    const tTight = 1 - Math.min(0.008, Math.max(0.0015, (strokeSize * 0.12) / len));
    pushPoint(out, lerp(tNear));
    pushPoint(out, lerp(tTight));
  }
  pushPoint(out, b);
}

function pushPoint(out: number[], point: Point): void {
  out.push(point.x, point.y, SHAPE_PRESSURE);
}
