/**
 * Adjusts a snapped shape as the user moves the pointer without lifting: lines and arrows turn and
 * stretch from their start, while closed shapes grow from their opposite corner or side. Pure.
 */
import { assertNever } from '@/shared/lib/assert';
import { clamp } from '@/shared/lib/clamp';
import { distance } from '../model/geometry';
import type { Point } from '../model/types';
import {
  AXIS_SNAP_RAD,
  LINE_SNAP_RAD,
  normalizeAngle,
  snapAngle,
  snapEndToAxis,
  snapRegular,
  unrotate,
} from './geometry';
import type { CleanShape, SnappedShape } from './types';

const MIN_EXTENT = 1;

export function adjustShape(snapped: SnappedShape, pointer: Point): CleanShape {
  const { initial, holdPoint } = snapped;
  const delta: Point = { x: pointer.x - holdPoint.x, y: pointer.y - holdPoint.y };

  switch (initial.kind) {
    case 'line': {
      const to = snapEndToAxis(
        initial.from,
        { x: initial.to.x + delta.x, y: initial.to.y + delta.y },
        LINE_SNAP_RAD,
      );
      return { kind: 'line', from: initial.from, to };
    }

    case 'arrow': {
      const to = snapEndToAxis(
        initial.from,
        { x: initial.to.x + delta.x, y: initial.to.y + delta.y },
        LINE_SNAP_RAD,
      );
      const len = distance(initial.from, to);
      return {
        kind: 'arrow',
        from: initial.from,
        to,
        headSize: clamp(initial.headSize, len * 0.06, len * 0.35),
      };
    }

    case 'rectangle':
      return adjustRectangle(initial, holdPoint, delta);

    case 'triangle':
      return adjustTriangle(initial, holdPoint, delta);

    case 'ellipse':
      return adjustEllipse(initial, holdPoint, delta);

    default:
      return assertNever(initial);
  }
}

function adjustRectangle(
  initial: Extract<CleanShape, { kind: 'rectangle' }>,
  holdPoint: Point,
  delta: Point,
): CleanShape {
  const cos = Math.cos(initial.rotation);
  const sin = Math.sin(initial.rotation);
  const cornerAt = (sx: number, sy: number): Point => {
    const offset = unrotate((sx * initial.width) / 2, (sy * initial.height) / 2, cos, sin);
    return { x: initial.center.x + offset.x, y: initial.center.y + offset.y };
  };

  // Anchor the corner opposite the one nearest where the pen rested.
  let nearX = -1;
  let nearY = -1;
  let nearDist = Infinity;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const d = distance(cornerAt(sx, sy), holdPoint);
    if (d < nearDist) {
      nearDist = d;
      nearX = sx;
      nearY = sy;
    }
  }
  const nearCorner = cornerAt(nearX, nearY);
  const oppCorner = cornerAt(-nearX, -nearY);
  const dx = nearCorner.x + delta.x - oppCorner.x;
  const dy = nearCorner.y + delta.y - oppCorner.y;

  const rawU = dx * cos + dy * sin;
  const rawV = -dx * sin + dy * cos;
  const [width, height] = snapRegular(
    Math.max(MIN_EXTENT, Math.abs(rawU)),
    Math.max(MIN_EXTENT, Math.abs(rawV)),
  );
  const half = unrotate(
    ((rawU < 0 ? -1 : 1) * width) / 2,
    ((rawV < 0 ? -1 : 1) * height) / 2,
    cos,
    sin,
  );
  return {
    kind: 'rectangle',
    center: { x: oppCorner.x + half.x, y: oppCorner.y + half.y },
    width,
    height,
    rotation: initial.rotation,
  };
}

function adjustTriangle(
  initial: Extract<CleanShape, { kind: 'triangle' }>,
  holdPoint: Point,
  delta: Point,
): CleanShape {
  const [v0, v1, v2] = initial.vertices;
  const d0 = distance(v0, holdPoint);
  const d1 = distance(v1, holdPoint);
  const d2 = distance(v2, holdPoint);
  const [near, o1, o2]: [Point, Point, Point] =
    d0 <= d1 && d0 <= d2 ? [v0, v1, v2] : d1 <= d2 ? [v1, v2, v0] : [v2, v0, v1];

  const anchor: Point = { x: (o1.x + o2.x) / 2, y: (o1.y + o2.y) / 2 };
  const d0x = near.x - anchor.x;
  const d0y = near.y - anchor.y;
  const l0 = Math.hypot(d0x, d0y);
  if (l0 < 1e-6) return initial;

  const dx = near.x + delta.x - anchor.x;
  const dy = near.y + delta.y - anchor.y;
  const scale = Math.max(MIN_EXTENT, Math.hypot(dx, dy)) / l0;
  let rot = normalizeAngle(Math.atan2(dy, dx) - Math.atan2(d0y, d0x));
  if (Math.abs(rot) <= LINE_SNAP_RAD) rot = 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  const move = (p: Point): Point => {
    const offset = unrotate((p.x - anchor.x) * scale, (p.y - anchor.y) * scale, cos, sin);
    return { x: anchor.x + offset.x, y: anchor.y + offset.y };
  };
  return { kind: 'triangle', vertices: [move(v0), move(v1), move(v2)] };
}

function adjustEllipse(
  initial: Extract<CleanShape, { kind: 'ellipse' }>,
  holdPoint: Point,
  delta: Point,
): CleanShape {
  const cos = Math.cos(initial.rotation);
  const sin = Math.sin(initial.rotation);
  const dx0 = holdPoint.x - initial.center.x;
  const dy0 = holdPoint.y - initial.center.y;
  const lu = dx0 * cos + dy0 * sin;
  const lv = -dx0 * sin + dy0 * cos;
  const radial = Math.hypot(lu / initial.rx, lv / initial.ry);
  // Point on the boundary toward holdPoint, and its opposite anchor across the center.
  const hx = radial > 1e-6 ? lu / radial : initial.rx;
  const hy = radial > 1e-6 ? lv / radial : 0;
  const offset = unrotate(hx, hy, cos, sin);
  const onBoundary: Point = { x: initial.center.x + offset.x, y: initial.center.y + offset.y };
  const anchor: Point = { x: initial.center.x - offset.x, y: initial.center.y - offset.y };
  const dragged: Point = { x: onBoundary.x + delta.x, y: onBoundary.y + delta.y };
  const center: Point = { x: (anchor.x + dragged.x) / 2, y: (anchor.y + dragged.y) / 2 };

  const dx = dragged.x - anchor.x;
  const dy = dragged.y - anchor.y;
  const isDiagonal = Math.abs(hx) >= 0.35 * initial.rx && Math.abs(hy) >= 0.35 * initial.ry;

  if (isDiagonal) {
    const [rx, ry] = snapRegular(
      Math.max(MIN_EXTENT, initial.rx * Math.abs((dx * cos + dy * sin) / (2 * hx))),
      Math.max(MIN_EXTENT, initial.ry * Math.abs((-dx * sin + dy * cos) / (2 * hy))),
    );
    if (rx === ry) {
      const r = Math.max(MIN_EXTENT, Math.hypot(dx, dy) / 2);
      return { kind: 'ellipse', center, rx: r, ry: r, rotation: 0 };
    }
    return { kind: 'ellipse', center, rx, ry, rotation: initial.rotation };
  }

  // Held near a pole: scale uniformly and turn with the pointer while keeping the opposite pole fixed.
  const scale = Math.max(MIN_EXTENT, Math.hypot(dx, dy)) / Math.max(1e-6, 2 * Math.hypot(hx, hy));
  const [rx, ry] = snapRegular(
    Math.max(MIN_EXTENT, initial.rx * scale),
    Math.max(MIN_EXTENT, initial.ry * scale),
  );
  if (rx === ry) return { kind: 'ellipse', center, rx, ry, rotation: 0 };
  const dAngle = normalizeAngle(
    Math.atan2(dy, dx) - Math.atan2(onBoundary.y - anchor.y, onBoundary.x - anchor.x),
  );
  return {
    kind: 'ellipse',
    center,
    rx,
    ry,
    rotation: snapAngle(initial.rotation + dAngle, Math.PI / 2, AXIS_SNAP_RAD),
  };
}
