import { describe, expect, it } from 'vitest';
import {
  fitToBox,
  freeLetterHeight,
  HANDWRITING_LINE_EMS,
  insideLetterBounds,
  MAX_DEFAULT_FILL_RATIO,
  SIZE_STEP,
  type FitCandidate,
} from './fitResult';

/** Synthetic wrapping model: breaks `totalChars` at `em` chars per line (0.55 em per char). */
function proseCandidates(totalChars: number, ems = HANDWRITING_LINE_EMS): FitCandidate[] {
  return ems.map((em) => {
    const lineChars = Number.isFinite(em) ? Math.max(1, Math.floor(em / 0.55)) : totalChars;
    const lines = Math.ceil(totalChars / lineChars);
    const usedChars = lines === 1 ? totalChars : lineChars;
    return {
      widthHint: em,
      size: { width: usedChars * 0.55, height: 1.4 + (lines - 1) * 1.85 },
    };
  });
}

describe('fitToBox', () => {
  it('picks a wide wrap in a wide box and a narrow wrap in a tall narrow box', () => {
    const candidates = proseCandidates(200);
    const wide = fitToBox({ width: 900, height: 280 }, candidates, { min: 6, max: Infinity });
    const narrow = fitToBox({ width: 280, height: 600 }, candidates, { min: 6, max: Infinity });

    expect(wide?.fits).toBe(true);
    expect(narrow?.fits).toBe(true);
    expect(wide!.widthHint).toBeGreaterThan(narrow!.widthHint);
    expect(Math.max(wide!.size.width / 900, wide!.size.height / 280)).toBeGreaterThan(0.85);
    expect(Math.max(narrow!.size.width / 280, narrow!.size.height / 600)).toBeGreaterThan(0.85);
  });

  it('keeps natural lines of a 4-line poem instead of rewrapping narrower', () => {
    const poemCandidates: FitCandidate[] = HANDWRITING_LINE_EMS.map((em) => {
      // Longest poem line is ~20 em wide; narrower widths split lines into 8 lines.
      if (em < 20) return { widthHint: em, size: { width: em, height: 14.5 } };
      return { widthHint: em, size: { width: 20, height: 7 } };
    });
    const choice = fitToBox({ width: 900, height: 300 }, poemCandidates, { min: 6, max: Infinity });
    expect(choice?.fits).toBe(true);
    expect(choice!.scale).toBeCloseTo(300 / 7, 1);
    expect(choice!.widthHint).toBe(Infinity);
  });

  it('preserves explicit poem/code lines over minor orphan-wrap gains, but still wraps in narrow columns', () => {
    const candidates: FitCandidate[] = [
      { widthHint: 10, size: { width: 9.5, height: 15 } },
      { widthHint: 16, size: { width: 15.8, height: 9.2 } }, // wraps 1 orphan word onto 5th line
      { widthHint: Infinity, size: { width: 17.8, height: 7.2 } }, // 4 intact poem lines
    ];
    // In a 400x210 medium box, orphan wrap gives 22.8 vs 22.5 unwrapped (~1.3%): keep lines intact.
    const medium = fitToBox({ width: 400, height: 210 }, candidates, { min: 6, max: Infinity }, 1, {
      preserveLines: true,
    });
    expect(medium?.widthHint).toBe(Infinity);

    // In a narrow 160x500 column, wrapping grows scale > 1.8x (16.8 vs 9.0): allow wrapping.
    const narrow = fitToBox({ width: 160, height: 500 }, candidates, { min: 6, max: Infinity }, 1, {
      preserveLines: true,
    });
    expect(narrow?.widthHint).toBe(10);
  });

  it('prefers balanced proportions when multiple wrappings hit the max cap', () => {
    const candidates: FitCandidate[] = [
      { widthHint: 60, size: { width: 18, height: 1.4 } }, // 1 ultra-wide strip
      { widthHint: 12, size: { width: 9, height: 3.3 } }, // 2 balanced lines
      { widthHint: 8, size: { width: 6, height: 5.1 } }, // 3 lines
    ];
    const choice = fitToBox({ width: 1000, height: 400 }, candidates, { min: 6, max: 55 });
    expect(choice?.scale).toBe(55);
    // 495x181.5 (balance 0.45) matches 1000x400 better than 990x77 (0.19) or 330x280.5 (0.33).
    expect(choice?.widthHint).toBe(12);
  });

  it('returns the least overflowing candidate when nothing fits even at min scale', () => {
    const candidates: FitCandidate[] = [
      { widthHint: 40, size: { width: 40, height: 2 } },
      { widthHint: 10, size: { width: 10, height: 8 } },
    ];
    const choice = fitToBox({ width: 80, height: 50 }, candidates, { min: 10, max: 50 });
    expect(choice?.fits).toBe(false);
    // width 10*10=100 (1.25x) vs height 8*10=80 (1.6x) => 1.6x overflow; vs 40*10=400 (5x overflow).
    expect(choice?.widthHint).toBe(10);
  });
});

describe('insideLetterBounds and freeLetterHeight', () => {
  it('caps default fill near surrounding writing, and lifts the cap for explicit fill or empty pages', () => {
    const target = { width: 900, height: 300 };
    expect(insideLetterBounds({ target, base: 22, zoom: 1, surrounding: 24 }).max).toBeCloseTo(
      24 * MAX_DEFAULT_FILL_RATIO,
    );
    expect(
      insideLetterBounds({ target, base: 22, zoom: 1, surrounding: 24, size: 'fill' }).max,
    ).toBe(Infinity);
    expect(insideLetterBounds({ target, base: 22, zoom: 1, surrounding: null }).max).toBe(Infinity);
  });

  it('compounds larger twice and reverses with smaller relative to current height', () => {
    const first = freeLetterHeight(22, 1, 'larger');
    const second = freeLetterHeight(22, 1, 'larger', first);
    const back = freeLetterHeight(22, 1, 'smaller', second);
    expect(first).toBeCloseTo(22 * SIZE_STEP);
    expect(second).toBeCloseTo(22 * SIZE_STEP * SIZE_STEP);
    expect(back).toBeCloseTo(first);
  });

  it('scales minimum letter height inversely with zoom for 15% zoom', () => {
    const zoomedOut = insideLetterBounds({
      target: { width: 5000, height: 1800 },
      base: 147,
      zoom: 0.15,
      surrounding: null,
    });
    const normal = insideLetterBounds({
      target: { width: 1000, height: 360 },
      base: 22,
      zoom: 1,
      surrounding: null,
    });
    expect(zoomedOut.min).toBeGreaterThan(normal.min * 4);
  });
});
