/**
 * Maps OneNote colors (Win32 COLORREF 0x00BBGGRR and RichText RGB tuples) to InnKI's theme-aware
 * palette keys or literal CSS colors.
 *
 * Near-black ink becomes `ink.default` so imported dark handwriting flips light in dark mode.
 */
import type { InkColor } from '@/features/canvas/model/types';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Win32 raster operation R2_MASKPEN, used by OneNote for highlighter strokes. */
const RASTER_OP_MASKPEN = 9;

/** Relative luminance below which a nearly neutral color is treated as theme-aware black ink.
 *  Includes OneNote's default charcoal black pen (#404040, luma 64) so it flips light in dark mode. */
const NEAR_BLACK_LUMA = 80;
const NEAR_BLACK_MAX_CHROMA = 28;

/** Named InnKI pen palette colors in light mode (matching styles/globals.css), plus OneNote's
 *  built-in dark pen presets so standard colored pens also stay bright and readable in dark mode. */
const PALETTE_TARGETS: ReadonlyArray<{ key: InkColor; rgb: Rgb }> = [
  { key: 'ink.blue', rgb: { r: 31, g: 95, b: 191 } },
  { key: 'ink.blue', rgb: { r: 0, g: 79, b: 139 } }, // OneNote desktop dark blue
  { key: 'ink.blue', rgb: { r: 0, g: 51, b: 153 } }, // OneNote classic blue
  { key: 'ink.red', rgb: { r: 209, g: 53, b: 43 } },
  { key: 'ink.red', rgb: { r: 192, g: 0, b: 0 } }, // OneNote dark red
  { key: 'ink.green', rgb: { r: 27, g: 138, b: 75 } },
  { key: 'ink.green', rgb: { r: 0, g: 128, b: 0 } }, // OneNote green
  { key: 'ink.orange', rgb: { r: 224, g: 123, b: 18 } },
];

/** Maximum Euclidean RGB distance to snap a OneNote standard pen color to a theme-aware palette key. */
const PALETTE_SNAP_DISTANCE = 58;

/** Decodes Win32 COLORREF (`0x00BBGGRR`) to RGB channels. */
export function decodeColorRef(colorRef: number): Rgb {
  return {
    r: colorRef & 0xff,
    g: (colorRef >> 8) & 0xff,
    b: (colorRef >> 16) & 0xff,
  };
}

/** Returns true if a stroke should be imported as a translucent highlighter rather than a pen. */
export function isHighlighterStroke(stroke: {
  raster_operation: number | null;
  transparency: number | null;
  pen_tip: number | null;
}): boolean {
  if (stroke.raster_operation === RASTER_OP_MASKPEN) return true;
  // In OneNote, transparency = 0 is opaque and > 0 is translucent (e.g. 127 = ~50% opacity).
  return (stroke.transparency ?? 0) > 20;
}

/** Maps a OneNote pen or text RGB color to an InnKI InkColor. */
export function mapPenColor(rgb: Rgb | null): InkColor {
  if (!rgb) return 'ink.default';
  if (isNearBlack(rgb)) return 'ink.default';

  // Snap close matches of InnKI's standard colors so they also adapt gracefully to dark mode.
  let closest: { key: InkColor; dist: number } | null = null;
  for (const target of PALETTE_TARGETS) {
    const dist = rgbDistance(rgb, target.rgb);
    if (dist <= PALETTE_SNAP_DISTANCE && (!closest || dist < closest.dist)) {
      closest = { key: target.key, dist };
    }
  }
  if (closest) return closest.key;

  return toHex(rgb);
}

/** Maps a OneNote highlighter stroke color + transparency to a translucent InnKI InkColor. */
export function mapHighlighterColor(rgb: Rgb | null, transparency: number | null): InkColor {
  if (!rgb) return 'ink.highlight-yellow';
  const alpha = highlighterAlpha(transparency);

  // Match InnKI's built-in highlight swatches when very close; keep exact RGB with opacity otherwise.
  if (rgb.r > 210 && rgb.g > 195 && rgb.b < 90) return 'ink.highlight-yellow';
  if (rgb.g > 170 && rgb.r < 110 && rgb.b < 130) return 'ink.highlight-green';
  if (rgb.r > 205 && rgb.g < 120 && rgb.b > 110) return 'ink.highlight-pink';

  return `rgb(${rgb.r} ${rgb.g} ${rgb.b} / ${alpha})`;
}

/** Converts OneNote's 0..255 transparency (0 = opaque) to a readable highlighter alpha (0.22..0.45). */
function highlighterAlpha(transparency: number | null): number {
  if (transparency === null || transparency <= 0) return 0.36;
  const raw = (255 - Math.min(255, transparency)) / 255;
  // Clamp so highlighters never obscure ink underneath or vanish completely.
  return Math.round(Math.min(0.45, Math.max(0.22, raw * 0.72)) * 100) / 100;
}

function isNearBlack({ r, g, b }: Rgb): boolean {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return luma <= NEAR_BLACK_LUMA && chroma <= NEAR_BLACK_MAX_CHROMA;
}

function rgbDistance(a: Rgb, b: Rgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function toHex({ r, g, b }: Rgb): string {
  const hex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
