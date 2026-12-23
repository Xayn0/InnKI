/** Lines, loops and arrows as a hand draws them: nearly straight, nearly round, nearly closed. */
import { distance } from '@/features/canvas/model/geometry';
import type { Point, Size } from '@/features/canvas/model/types';
import type { Hand } from './Hand';
import type { PenLine, PenPoint } from './line';

/** `size` is the height of a capital letter. All deviations are relative to it. */
export function looseLine(from: Point, to: Point, size: number, hand: Hand): PenLine {
  return { points: loosePoints(from, to, size, hand) };
}

/** A line through all points, with sharp turns at each of them. */
export function loosePolyline(corners: readonly Point[], size: number, hand: Hand): PenLine {
  const points = corners.slice(1).flatMap((corner, index) => {
    // `index` counts from the second corner, so it is the position of the one before.
    const [start, ...rest] = loosePoints(corners[index]!, corner, size, hand);
    const last = rest.at(-1);
    if (last) last.corner = true;
    // Each part starts where the last one ended.
    return index === 0 && start ? [start, ...rest] : rest;
  });
  return { points };
}

/** Longer lines sway more, but never so much that they look bent. */
function loosePoints(from: Point, to: Point, size: number, hand: Hand): PenPoint[] {
  const length = distance(from, to);
  if (length === 0) return [from];
  const across = { x: (to.y - from.y) / length, y: (from.x - to.x) / length };
  const parts = Math.min(8, Math.max(1, Math.round(length / (2.2 * size))));
  const sway = Math.min(0.05 * size, 0.02 * length);
  const bow = hand.vary(Math.min(0.08 * size, 0.015 * length));
  return Array.from({ length: parts + 1 }, (_, index) => {
    const t = index / parts;
    const aside = bow * Math.sin(t * Math.PI) + hand.vary(sway);
    return {
      x: from.x + (to.x - from.x) * t + across.x * aside,
      y: from.y + (to.y - from.y) * t + across.y * aside,
    };
  });
}

/**
 * A closed shape around `center`: a circle, or a flatter loop around a long label. The pen starts
 * at the top left, goes around against the clock and ends a little past its start.
 */
export function loop(center: Point, { width, height }: Size, size: number, hand: Hand): PenLine {
  const steps = 11;
  const start = -0.68 * Math.PI + hand.vary(0.25);
  const overshoot = 0.16 + hand.vary(0.14);
  const tilt = hand.vary(0.12);
  const spread = Math.min(0.045 * Math.min(width, height), 0.16 * size);
  // Long loops have fuller corners than an ellipse, so that the label fits in.
  const fullness = Math.min(1, 0.55 + (0.45 * height) / width);
  const points = Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const angle = start - t * (2 * Math.PI + overshoot);
    // The end does not hit the start exactly.
    const radius = 1 + (t - 0.5) * (0.05 + hand.vary(0.05));
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const x = Math.sign(cos) * Math.abs(cos) ** fullness * (width / 2) * radius;
    const y = Math.sign(sin) * Math.abs(sin) ** fullness * (height / 2) * radius;
    return {
      x: center.x + x + tilt * y + hand.vary(spread),
      y: center.y + y - (tilt * x * height) / width + hand.vary(spread),
    };
  });
  return { points };
}

/** The two short strokes at the end of an arrow, drawn as one line through its tip. */
export function arrowhead(tip: Point, angle: number, size: number, hand: Hand): PenLine {
  const side = (offset: number): Point => {
    const direction = angle + Math.PI + offset + hand.vary(0.12);
    const length = size * (0.36 + hand.vary(0.06));
    return { x: tip.x + Math.cos(direction) * length, y: tip.y + Math.sin(direction) * length };
  };
  return { points: [side(0.5), { ...tip, corner: true }, side(-0.5)] };
}
