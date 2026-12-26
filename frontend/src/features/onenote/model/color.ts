import type { InkColor } from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import type { ParsedStroke } from './parsedSection';

export type Rgb = [red: number, green: number, blue: number];

const HIGHLIGHTER_OPERATION = 9;

const MIN_HIGHLIGHTER_TRANSPARENCY = 20;
const USUAL_HIGHLIGHTER_OPACITY = 0.36;

const MAX_BLACK_BRIGHTNESS = 80;
const MAX_BLACK_SATURATION = 28;

const PEN_COLORS: ReadonlyArray<{ ink: InkColor; rgb: Rgb }> = [
  { ink: 'ink.blue', rgb: [31, 95, 191] },
  { ink: 'ink.blue', rgb: [0, 79, 139] },
  { ink: 'ink.blue', rgb: [0, 51, 153] },
  { ink: 'ink.red', rgb: [209, 53, 43] },
  { ink: 'ink.red', rgb: [192, 0, 0] },
  { ink: 'ink.green', rgb: [27, 138, 75] },
  { ink: 'ink.green', rgb: [0, 128, 0] },
  { ink: 'ink.orange', rgb: [224, 123, 18] },
];

const MAX_PEN_COLOR_DISTANCE = 58;

export function decodeColorRef(colorRef: number): Rgb {
  return [colorRef & 0xff, (colorRef >> 8) & 0xff, (colorRef >> 16) & 0xff];
}

export function isHighlighterStroke({
  raster_operation,
  transparency,
}: Pick<ParsedStroke, 'raster_operation' | 'transparency'>): boolean {
  return (
    raster_operation === HIGHLIGHTER_OPERATION || (transparency ?? 0) > MIN_HIGHLIGHTER_TRANSPARENCY
  );
}

export function mapPenColor(rgb: Rgb | null): InkColor {
  if (!rgb || isAlmostBlack(rgb)) return 'ink.default';
  const [closest] = PEN_COLORS.map((color) => ({
    ink: color.ink,
    distance: colorDistance(rgb, color.rgb),
  }))
    .filter(({ distance }) => distance <= MAX_PEN_COLOR_DISTANCE)
    .toSorted((a, b) => a.distance - b.distance);
  return closest?.ink ?? toHex(rgb);
}

export function mapHighlighterColor(rgb: Rgb | null, transparency: number | null): InkColor {
  if (!rgb) return 'ink.highlight-yellow';
  const [red, green, blue] = rgb;
  if (red > 210 && green > 195 && blue < 90) return 'ink.highlight-yellow';
  if (red < 110 && green > 170 && blue < 130) return 'ink.highlight-green';
  if (red > 205 && green < 120 && blue > 110) return 'ink.highlight-pink';
  return `rgb(${red} ${green} ${blue} / ${highlighterOpacity(transparency)})`;
}

function highlighterOpacity(transparency: number | null): number {
  if (!transparency) return USUAL_HIGHLIGHTER_OPACITY;
  const opacity = clamp((1 - transparency / 255) * 0.72, 0.22, 0.45);
  return Math.round(opacity * 100) / 100;
}

function isAlmostBlack([red, green, blue]: Rgb): boolean {
  const brightness = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const saturation = Math.max(red, green, blue) - Math.min(red, green, blue);
  return brightness <= MAX_BLACK_BRIGHTNESS && saturation <= MAX_BLACK_SATURATION;
}

function colorDistance(a: Rgb, b: Rgb): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
