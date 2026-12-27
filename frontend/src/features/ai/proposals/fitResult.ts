import type { Size } from '@/features/canvas/model/types';
import { clamp } from '@/shared/lib/clamp';
import type { SizeHint } from '../protocol';

export const SIZE_STEP = 1.5;

export const MAX_DEFAULT_FILL_RATIO = 2.5;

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

export const BLOCK_CANDIDATE_WIDTHS: readonly number[] = [
  140, 190, 250, 320, 400, 480, 600, 720, 900,
];

const FIT_EPS = 1e-3;
const SCALE_TIE_RATIO = 0.02;
const BALANCE_TIE = 0.02;

const PRESERVE_LINES_GAIN = 1.4;

export interface FitCandidate {
  widthHint: number;

  size: Size;
}

export interface FitChoice {
  widthHint: number;

  scale: number;

  natural: Size;

  size: Size;
  fits: boolean;
}

export interface ScaleBounds {
  min: number;
  max: number;
}

export interface FitOptions {
  preserveLines?: boolean;
}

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

  base: number;

  zoom: number;

  surrounding: number | null;
  size?: SizeHint;

  scaleFactor?: number;

  current?: number;
}

export function insideLetterBounds({
  target,
  base,
  zoom,
  surrounding,
  size,
  scaleFactor,
  current,
}: InsideBoundsOptions): ScaleBounds {
  const safeZoom = Math.max(zoom, 0.05);
  const min = Math.max(2, Math.min(base * 0.25, 10 / safeZoom, target.height * 0.45));
  if (scaleFactor !== undefined)
    return { min, max: Math.max(min, (current ?? base) * scaleFactor) };
  if (size === 'fill') return { min, max: Infinity };
  if (size === 'larger') return { min, max: Math.max(min, (current ?? base) * SIZE_STEP) };
  if (size === 'smaller') return { min, max: Math.max(min, (current ?? base) / SIZE_STEP) };
  const max = surrounding !== null ? Math.max(min, surrounding * MAX_DEFAULT_FILL_RATIO) : Infinity;
  return { min, max };
}

export function freeLetterHeight(
  base: number,
  zoom: number,
  size?: SizeHint,
  current?: number,
  scaleFactor?: number,
): number {
  const min = Math.max(10, 12 / Math.max(zoom, 0.05));
  const origin = current ?? base;
  if (scaleFactor !== undefined) return Math.max(min, origin * scaleFactor);
  if (size === 'larger') return origin * SIZE_STEP;
  if (size === 'smaller') return Math.max(min, origin / SIZE_STEP);
  return base;
}
