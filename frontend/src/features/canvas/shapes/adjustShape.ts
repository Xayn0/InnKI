/**
 * Adjusts a snapped shape as the user moves the pointer without lifting: lines and arrows turn and
 * stretch from their start, while closed shapes grow from their opposite corner or side. Pure.
 */
import { assertNever } from '@/shared/lib/assert';
import { distance } from '../model/geometry';
import type { Point } from '../model/types';
import {
  AXIS_SNAP_RAD,
  LINE_SNAP_RAD,
  normalizeAngle,
  REGULAR_SNAP_RATIO,
  snapAngle,
  snapEndToAxis,
} from './geometry';
import type { CleanShape, SnappedShape } from './types';

const MIN_EXTENT = 1;

export function adjustShape(snapped: SnappedShape, pointer: Point): CleanShape {
  const { initial, holdPoint } = snapped;
  const delta: Point = { x: pointer.x - holdPoint.x, y: pointer.y - holdPoint.y };

  switch (initial.kind) {
    case 'line': {
      const rawTo: Point = { x: initial.to.x + delta.x, y: initial.to.y + delta.y };
      return {
        kind: 'line',
        from: initial.from,
        to: snapEndToAxis(initial.from, rawTo, LINE_SNAP_RAD),
      };
    }

    case 'arrow': {
      const rawTo: Point = { x: initial.to.x + delta.x, y: initial.to.y + delta.y };
      const to = snapEndToAxis(initial.from, rawTo, LINE_SNAP_RAD);
      const len = distance(initial.from, to);
      const headSize = Math.min(len * 0.35, Math.max(len * 0.06, initial.headSize));
      return { kind: 'arrow', from: initial.from, to, headSize };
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
  const hw = initial.width / 2;
  const hh = initial.height / 2;

  const cornerAt = (sx: number, sy: number): Point => ({
    x: initial.center.x + sx * hw * cos - sy * hh * sin,
    y: initial.center.y + sx * hw * sin + sy * hh * cos,
  });

  // Anchor the corner opposite the one nearest where the pen rested.
  const signs: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  let nearSign = signs[0]!;
  let nearDist = Infinity;
  for (const sign of signs) {
    const d = distance(cornerAt(sign[0], sign[1]), holdPoint);
    if (d < nearDist) {
      nearDist = d;
      nearSign = sign;
    }
  }
  const nearCorner = cornerAt(nearSign[0], nearSign[1]);
  const oppCorner = cornerAt(-nearSign[0], -nearSign[1]);
  const dragged: Point = { x: nearCorner.x + delta.x, y: nearCorner.y + delta.y };

  const dx = dragged.x - oppCorner.x;
  const dy = dragged.y - oppCorner.y;
  let du = dx * cos + dy * sin;
  let dv = -dx * sin + dy * cos;
  const absU = Math.max(MIN_EXTENT, Math.abs(du));
  const absV = Math.max(MIN_EXTENT, Math.abs(dv));
  const signU = du < 0 ? -1 : 1;
  const signV = dv < 0 ? -1 : 1;

  let width = absU;
  let height = absV;
  if (Math.min(absU, absV) / Math.max(absU, absV) >= REGULAR_SNAP_RATIO) {
    const side = (absU + absV) / 2;
    width = side;
    height = side;
  }
  du = signU * width;
  dv = signV * height;

  return {
    kind: 'rectangle',
    center: {
      x: oppCorner.x + (du * cos - dv * sin) / 2,
      y: oppCorner.y + (du * sin + dv * cos) / 2,
    },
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
  const { vertices } = initial;
  let nearIdx = 0;
  let nearDist = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const d = distance(vertices[i]!, holdPoint);
    if (d < nearDist) {
      nearDist = d;
      nearIdx = i;
    }
  }
  const o1 = vertices[(nearIdx + 1) % 3]!;
  const o2 = vertices[(nearIdx + 2) % 3]!;
  const anchor: Point = { x: (o1.x + o2.x) / 2, y: (o1.y + o2.y) / 2 };
  const near = vertices[nearIdx]!;
  const d0x = near.x - anchor.x;
  const d0y = near.y - anchor.y;
  const l0 = Math.hypot(d0x, d0y);
  if (l0 < 1e-6) return initial;

  const dragged: Point = { x: near.x + delta.x, y: near.y + delta.y };
  const dx = dragged.x - anchor.x;
  const dy = dragged.y - anchor.y;
  const l = Math.max(MIN_EXTENT, Math.hypot(dx, dy));
  const scale = l / l0;
  let rot = normalizeAngle(Math.atan2(dy, dx) - Math.atan2(d0y, d0x));
  if (Math.abs(rot) <= LINE_SNAP_RAD) rot = 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  const transform = (p: Point): Point => {
    const px = (p.x - anchor.x) * scale;
    const py = (p.y - anchor.y) * scale;
    return {
      x: anchor.x + px * cos - py * sin,
      y: anchor.y + px * sin + py * cos,
    };
  };
  return {
    kind: 'triangle',
    vertices: [transform(vertices[0]), transform(vertices[1]), transform(vertices[2])],
  };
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
  // Point on the boundary in the direction of holdPoint, and its opposite anchor across the center.
  const hx = radial > 1e-6 ? lu / radial : initial.rx;
  const hy = radial > 1e-6 ? lv / radial : 0;
  const onBoundary: Point = {
    x: initial.center.x + hx * cos - hy * sin,
    y: initial.center.y + hx * sin + hy * cos,
  };
  const anchor: Point = {
    x: initial.center.x - (hx * cos - hy * sin),
    y: initial.center.y - (hx * sin + hy * cos),
  };
  const dragged: Point = { x: onBoundary.x + delta.x, y: onBoundary.y + delta.y };
  const center: Point = { x: (anchor.x + dragged.x) / 2, y: (anchor.y + dragged.y) / 2 };

  const dx = dragged.x - anchor.x;
  const dy = dragged.y - anchor.y;
  const isDiagonal = Math.abs(hx) >= 0.35 * initial.rx && Math.abs(hy) >= 0.35 * initial.ry;

  if (isDiagonal) {
    const du = dx * cos + dy * sin;
    const dv = -dx * sin + dy * cos;
    const rx = Math.max(MIN_EXTENT, initial.rx * Math.abs(du / (2 * hx)));
    const ry = Math.max(MIN_EXTENT, initial.ry * Math.abs(dv / (2 * hy)));
    if (Math.min(rx, ry) / Math.max(rx, ry) >= REGULAR_SNAP_RATIO) {
      const r = Math.max(MIN_EXTENT, Math.hypot(dx, dy) / 2);
      return { kind: 'ellipse', center, rx: r, ry: r, rotation: 0 };
    }
    return { kind: 'ellipse', center, rx, ry, rotation: initial.rotation };
  }

  // Held near a pole: scale uniformly (and turn with the pointer) so the opposite pole stays fixed.
  const baseSpan = Math.max(1e-6, 2 * Math.hypot(hx, hy));
  const newSpan = Math.max(MIN_EXTENT, Math.hypot(dx, dy));
  const scale = newSpan / baseSpan;
  const rx = Math.max(MIN_EXTENT, initial.rx * scale);
  const ry = Math.max(MIN_EXTENT, initial.ry * scale);
  if (Math.min(rx, ry) / Math.max(rx, ry) >= REGULAR_SNAP_RATIO) {
    const r = (rx + ry) / 2;
    return { kind: 'ellipse', center, rx: r, ry: r, rotation: 0 };
  }
  const dAngle = normalizeAngle(
    Math.atan2(dy, dx) - Math.atan2(onBoundary.y - anchor.y, onBoundary.x - anchor.x),
  );
  const rotation = snapAngle(initial.rotation + dAngle, Math.PI / 2, AXIS_SNAP_RAD);
  return { kind: 'ellipse', center, rx, ry, rotation };
}
