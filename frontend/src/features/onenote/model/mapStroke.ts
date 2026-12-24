/** A line drawn in OneNote as ink on the canvas. */
import { createStrokeElement, type StrokeElement } from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import { decodeColorRef, isHighlighterStroke, mapHighlighterColor, mapPenColor } from './color';
import type { ParsedStroke } from './parsedSection';
import { HALF_INCH, HIMETRIC, round } from './units';

/** `usual` is for strokes without a size. */
const PEN_SIZES = { min: 1.8, usual: 2.5, max: 28 };
const HIGHLIGHTER_SIZES = { min: 10, usual: 18, max: 44 };
/** Light and fast strokes get thinner here than in OneNote. */
const PEN_BOOST = 1.25;
const USUAL_PRESSURE = 0.5;

export function mapStroke(stroke: ParsedStroke): StrokeElement {
  const points = pointsOnCanvas(stroke);
  const color = stroke.color === null ? null : decodeColorRef(stroke.color);
  const tip = Math.max(stroke.width, stroke.height) * HIMETRIC;
  if (isHighlighterStroke(stroke)) {
    return createStrokeElement(points, {
      tool: 'highlighter',
      color: mapHighlighterColor(color, stroke.transparency),
      size: strokeSize(tip, HIGHLIGHTER_SIZES),
      simulatePressure: false,
    });
  }
  return createStrokeElement(points, {
    tool: 'pen',
    color: mapPenColor(color),
    size: strokeSize(tip * PEN_BOOST, PEN_SIZES),
    simulatePressure: stroke.ignore_pressure || !stroke.has_pressure,
  });
}

function strokeSize(tip: number, { min, usual, max }: typeof PEN_SIZES): number {
  return round(clamp(tip > 0 ? tip : usual, min, max));
}

function pointsOnCanvas({ points, offset_x, offset_y }: ParsedStroke): number[] {
  return points.map((value, index) => {
    switch (index % 3) {
      case 0:
        return value * HIMETRIC + offset_x * HALF_INCH;
      case 1:
        return value * HIMETRIC + offset_y * HALF_INCH;
      default:
        return value < 0 ? USUAL_PRESSURE : value;
    }
  });
}
