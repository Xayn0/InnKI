/** The units of OneNote in units of the canvas, and how precisely we store numbers. */

/** Makes writing from OneNote about as large as people write here, where the dots are 24 px apart. */
const SCALE = 1.15;
const PX_PER_INCH = 96;

export const HALF_INCH = (PX_PER_INCH / 2) * SCALE;
/** A hundredth of a millimeter, the unit of ink. */
export const HIMETRIC = (PX_PER_INCH / 2540) * SCALE;
/** The unit of font sizes. */
export const POINT = (PX_PER_INCH / 72) * SCALE;

/** Two decimals are finer than anyone can see, and keep drafts small. */
export function round(value: number): number {
  return Math.round(value * 100) / 100;
}
