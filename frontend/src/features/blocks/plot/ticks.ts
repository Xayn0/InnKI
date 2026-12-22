/** Axis ticks at round numbers, and how to write them. */

export interface Ticks {
  values: number[];
  format(value: number): string;
}

/** About `target` ticks inside [min, max], at multiples of 1, 2 or 5 times a power of ten. */
export function niceTicks(min: number, max: number, target: number): Ticks {
  const step = niceStep((max - min) / Math.max(target, 1));
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const values = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) =>
    // Going through the exponent avoids 0.30000000000000004. Adding 0 turns -0 into 0.
    Number(((first + index) * step + 0).toPrecision(12)),
  );
  return { values, format: tickFormat(step, Math.max(Math.abs(min), Math.abs(max))) };
}

function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const digit = rough / power;
  const nice = digit < 1.5 ? 1 : digit < 3.5 ? 2 : digit < 7.5 ? 5 : 10;
  return nice * power;
}

function tickFormat(step: number, largest: number): (value: number) => string {
  if (largest >= 1e5 || step < 1e-3) return scientific;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return (value) => value.toFixed(decimals).replace('-', '−');
}

const SUPERSCRIPTS: Record<string, string> = { '-': '⁻' };
[...'⁰¹²³⁴⁵⁶⁷⁸⁹'].forEach((character, digit) => (SUPERSCRIPTS[digit] = character));

/** 250000 → 2.5·10⁵ */
function scientific(value: number): string {
  if (value === 0) return '0';
  const [mantissa = '', exponent = ''] = value.toExponential(2).split('e');
  const digits = [...exponent.replace('+', '')].map((character) => SUPERSCRIPTS[character]);
  return `${Number(mantissa)}·10${digits.join('')}`.replace('-', '−');
}
