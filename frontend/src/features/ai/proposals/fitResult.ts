/**
 * Pure search for the largest legible size and line wrapping that fits content into a target box,
 * plus relative sizing rules for "fill", "larger", and "smaller".
 */
import type { Size } from '@/features/canvas/model/types';
import { clamp } from '@/shared/lib/clamp';
import type { SizeHint } from '../protocol';

/** Multiplier per "larger" / "smaller" step. */
export const SIZE_STEP = 1.5;

/**
 * Default upper limit inside a drawn frame relative to surrounding user writing, so a short label
 * in a huge frame stays proportional unless the user asks to fill it.
 */
export const MAX_DEFAULT_FILL_RATIO = 2.5;

/** Candidate wrapping widths (in capital heights) for handwritten content inside a frame. */
export const HANDWRITING_LINE_EMS: readonly number[] = [
  8,
  10,
  13,
  16,
  20,
  25,
  31,
  39,
  49,
  62,
  Infinity,
];

/** Candidate unscaled CSS widths (px) for typed Markdown blocks inside a frame. */
export const BLOCK_CANDIDATE_WIDTHS: readonly number[] = [
  140, 190, 250, 320, 400, 480, 600, 720, 900,
];

const FIT_EPS = 1e-3;
const SCALE_TIE_RATIO = 0.02;
const BALANCE_TIE = 0.02;
/** Keep author-broken lines (poems, code) unbroken unless wrapping increases letter height by >40%. */
const PRESERVE_LINES_GAIN = 1.4;

export interface FitCandidate {
  /** The width that `size` goes with: of a line (in capital heights), or of a block (in CSS px). */
  widthHint: number;
  /** Natural size measured at `refScale`. */
  size: Size;
}

export interface FitChoice {
  widthHint: number;
  /** Chosen scale (capital height for handwriting, or block scale for typed content). */
  scale: number;
  /** The size of the chosen candidate, as it was measured. */
  natural: Size;
  /** Expected rendered size at `scale`. */
  size: Size;
  fits: boolean;
}

export interface ScaleBounds {
  min: number;
  max: number;
}

export interface FitOptions {
  /** Prefer the widest (unwrapped) candidate so explicit line breaks in poems/code stay intact. */
  preserveLines?: boolean;
}

/**
 * Picks the candidate wrapping and scale in `[bounds.min, bounds.max]` that fits inside `target`
 * at the largest size. Ties within 2% prefer better aspect balance, then wider natural lines.
 * With `preserveLines`, keeps the widest (unwrapped) layout unless wrapping grows scale by >40%.
 */
export function fitToBox(
  target: Size,
  candidates: readonly FitCandidate[],
  bounds: ScaleBounds,
  refScale = 1,
  options?: FitOptions,
): FitChoice | null {
  if (target.width <= 0 || target.height <= 0 || refScale <= 0) return null;
  type Scored = FitChoice & { overflow: number; balance: number };
  let best: Scored | null = null;
  let widest: Scored | null = null;

  for (const { widthHint, size } of candidates) {
    if (size.width <= 0 || size.height <= 0) continue;
    const raw = refScale * Math.min(target.width / size.width, target.height / size.height);
    const scale = clamp(raw, bounds.min, bounds.max);
    const factor = scale / refScale;
    const rendered: Size = { width: size.width * factor, height: size.height * factor };
    const ratioW = rendered.width / target.width;
    const ratioH = rendered.height / target.height;
    const overflow = Math.max(ratioW, ratioH);
    const fits = overflow <= 1 + FIT_EPS;
    const balance = Math.min(ratioW, ratioH);
    const next: Scored = {
      widthHint,
      scale,
      natural: size,
      size: rendered,
      fits,
      overflow,
      balance,
    };
    if (!best || isBetterFit(next, best)) best = next;
    if (!widest || next.widthHint > widest.widthHint) widest = next;
  }

  if (!best) return null;
  const chosen =
    options?.preserveLines && widest?.fits && best.scale <= widest.scale * PRESERVE_LINES_GAIN
      ? widest
      : best;
  return {
    widthHint: chosen.widthHint,
    scale: chosen.scale,
    natural: chosen.natural,
    size: chosen.size,
    fits: chosen.fits,
  };
}

function isBetterFit(
  a: FitChoice & { overflow: number; balance: number },
  b: FitChoice & { overflow: number; balance: number },
): boolean {
  if (a.fits !== b.fits) return a.fits;
  if (!a.fits) return a.overflow < b.overflow;
  const maxScale = Math.max(a.scale, b.scale);
  if (Math.abs(a.scale - b.scale) > maxScale * SCALE_TIE_RATIO) return a.scale > b.scale;
  if (Math.abs(a.balance - b.balance) > BALANCE_TIE) return a.balance > b.balance;
  return a.widthHint > b.widthHint;
}

export interface InsideBoundsOptions {
  target: Size;
  /** Usual or local capital height (world units). */
  base: number;
  /** Screen pixels per world unit. */
  zoom: number;
  /** Capital height of surrounding user writing, or null when the page has no other writing. */
  surrounding: number | null;
  size?: SizeHint;
  /** Current capital height of the result being resized or replaced, if any. */
  current?: number;
}

/**
 * Allowed capital-height range when composing inside a box. Scale-invariant across zoom levels.
 */
export function insideLetterBounds({
  target,
  base,
  zoom,
  surrounding,
  size,
  current,
}: InsideBoundsOptions): ScaleBounds {
  const safeZoom = Math.max(zoom, 0.05);
  const min = Math.max(2, Math.min(base * 0.25, 10 / safeZoom, target.height * 0.45));
  if (size === 'fill') return { min, max: Infinity };
  if (size === 'larger') return { min, max: Math.max(min, (current ?? base) * SIZE_STEP) };
  if (size === 'smaller') return { min, max: Math.max(min, (current ?? base) / SIZE_STEP) };
  const max = surrounding !== null ? Math.max(min, surrounding * MAX_DEFAULT_FILL_RATIO) : Infinity;
  return { min, max };
}

/** Target capital height on free paper (outside a drawn frame). */
export function freeLetterHeight(
  base: number,
  zoom: number,
  size?: SizeHint,
  current?: number,
): number {
  const min = Math.max(2, 8 / Math.max(zoom, 0.05));
  const origin = current ?? base;
  if (size === 'larger') return origin * SIZE_STEP;
  if (size === 'smaller') return Math.max(min, origin / SIZE_STEP);
  return base;
}
