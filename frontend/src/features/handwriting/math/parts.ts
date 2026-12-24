/**
 * The two-dimensional parts of a formula: fractions, scripts, roots, accents, matrices and brackets.
 * They arrange boxes that are written already, and add their own lines. `size` is always the height
 * of a capital letter in the surrounding formula.
 */
import { advance, outlineOf } from '../glyphs/outline';
import { combine, lineArt, moveLines, scaleBox, type Box, type Placed } from '../layout/box';
import { writeText } from '../layout/writeText';
import type { Hand } from '../pen/Hand';
import { mapLine } from '../pen/line';
import { looseLine, loosePolyline } from '../pen/shapes';

/** Height of fraction bars and of the middle of operators above the baseline. */
export const AXIS = 0.32;

/** How far something reaches above and below the baseline. */
export type Reach = Pick<Box, 'ascent' | 'descent'>;

/** Where `next` starts when the eye should see `gap` between it and the box before. */
export function startAfter(
  first: Box,
  next: Box,
  gap: number,
  size: number,
  { y = 0, maxOverlap }: { y?: number; maxOverlap?: number } = {},
): number {
  if (first.lines.length === 0 || next.lines.length === 0) return first.width + gap;
  const outlines = [first.lines, moveLines(next.lines, { x: 0, y })] as const;
  return advance(outlineOf(outlines[0], size), outlineOf(outlines[1], size), gap, size, maxOverlap);
}

export function fraction(over: Box, under: Box, hasBar: boolean, size: number, hand: Hand): Box {
  const width = Math.max(over.width, under.width) + (hasBar ? 0.36 : 0) * size;
  const gap = (hasBar ? 0.17 : 0.12) * size;
  const centered = (box: Box, y: number): Placed => ({
    box,
    x: (width - box.width) / 2 + hand.vary(0.05 * size),
    y,
  });
  const parts = [centered(over, -AXIS * size - gap - over.descent)];
  if (hasBar) {
    const tilt = hand.vary(0.04 * size);
    const from = { x: hand.vary(0.06 * size), y: -AXIS * size + tilt };
    const to = { x: width + hand.vary(0.06 * size), y: -AXIS * size - tilt };
    parts.push(lineArt([looseLine(from, to, size, hand)]));
  }
  // Letters without ascenders would otherwise stick to the bar.
  parts.push(centered(under, -AXIS * size + gap + Math.max(under.ascent, 0.6 * size)));
  return combine(parts, width);
}

export interface Scripts {
  over?: Box;
  under?: Box;
}

/** Exponent and index at the right of their base. */
export function scripts(base: Box, { over, under }: Scripts, size: number, hand: Hand): Box {
  const parts: Placed[] = [{ box: base, x: 0, y: 0 }];
  const place = (box: Box, y: number) => {
    const x = startAfter(base, box, 0.14 * size, size, { y, maxOverlap: 0.45 });
    // Never back over the base, however much room there is.
    parts.push({ box, x: Math.max(x, base.width * 0.5), y });
  };
  if (over) {
    const raised = Math.max(0.48 * size, base.ascent - 0.38 * size);
    // Tall exponents such as fractions start above the middle of the base as well.
    place(over, -Math.max(raised, over.descent + 0.4 * size) + hand.vary(0.04 * size));
  }
  if (under) {
    place(under, Math.max(0.24 * size, base.descent - 0.05 * size) + hand.vary(0.03 * size));
  }
  return combine(parts);
}

/** Limits above and below their operator, and labels of braces and arrows. */
export function limits(base: Box, { over, under }: Scripts, size: number, hand: Hand): Box {
  const width = Math.max(base.width, over?.width ?? 0, under?.width ?? 0);
  const gap = 0.2 * size;
  const centered = (box: Box, y: number): Placed => ({
    box,
    x: (width - box.width) / 2 + hand.vary(0.04 * size),
    y,
  });
  return combine(
    [
      ...(over ? [centered(over, -base.ascent - gap - over.descent)] : []),
      centered(base, 0),
      ...(under ? [centered(under, base.descent + gap + under.ascent)] : []),
    ],
    width,
  );
}

/** The root sign is one line: the hook, down, up and along the top. */
export function root(content: Box, index: Box | undefined, size: number, hand: Hand): Box {
  const top = -Math.max(content.ascent, 0.6 * size) - 0.2 * size;
  const bottom = Math.max(content.descent, 0.04 * size);
  const sign = Math.max(0, (index?.width ?? 0) - 0.18 * size);
  const start = sign + 0.52 * size;
  const end = start + content.width + 0.16 * size;
  const vary = () => hand.vary(0.04 * size);
  const middle = (top + bottom) / 2;
  const hook = [
    { x: sign, y: middle + 0.12 * size + vary() },
    { x: sign + 0.13 * size, y: middle + vary() },
    { x: sign + 0.29 * size + vary(), y: bottom },
    { x: sign + 0.47 * size, y: top + vary() },
  ];
  const line = loosePolyline(hook, size, hand);
  const [, ...bar] = looseLine(hook[3]!, { x: end, y: top + vary() }, size, hand).points;
  line.points.push(...bar);
  return combine(
    [
      ...(index ? [{ box: index, x: 0, y: middle - 0.14 * size - index.descent }] : []),
      lineArt([line]),
      { box: content, x: start, y: 0 },
    ],
    end,
  );
}

/** Accents that are as wide as what they are on. The others keep their size. */
const WIDE_ACCENTS = new Set('‾¯→←↔⏞⏟_');

export function accent(
  base: Box,
  symbol: string,
  side: 'above' | 'below',
  size: number,
  hand: Hand,
): Box {
  const mark = writeText(symbol, { size, letters: 'accent' }, hand);
  const span = Math.max(base.width, 0.4 * size);
  const isWide = WIDE_ACCENTS.has(symbol) || span > 0.9 * size;
  // A hat or a tilde that only got wider would look like a line.
  const heightening = isWide && !WIDE_ACCENTS.has(symbol) ? 1.6 : 1;
  const widened = isWide ? scaleBox(mark, span / (mark.width || 1), heightening) : mark;
  const gap = 0.12 * size;
  return combine(
    [
      { box: base, x: 0, y: 0 },
      {
        box: widened,
        // Where letters lean to the right, what is above them has to move along.
        x: (base.width - widened.width) / 2 + (side === 'above' ? 0.55 * hand.slant * size : 0),
        y: side === 'above' ? -base.ascent - gap : base.descent + gap + widened.ascent,
      },
    ],
    base.width,
  );
}

/** Makes a bracket or an integral as tall as what it belongs to. It never gets smaller. */
export function stretch(box: Box, reach: Reach, size: number): Box {
  const margin = 0.08 * size;
  const ascent = Math.max(box.ascent, reach.ascent + margin);
  const descent = Math.max(box.descent, reach.descent + margin);
  const ratio = (ascent + descent) / (box.ascent + box.descent || 1);
  if (ratio < 1.05) return box;
  const widening = Math.min(1.6, ratio ** 0.4);
  const lines = box.lines.map((line) =>
    mapLine(line, ({ x, y }) => ({ x: x * widening, y: (y + box.ascent) * ratio - ascent })),
  );
  return { lines, width: box.width * widening, ascent, descent };
}

/** Moves a box so that its middle is at the height of fraction bars. */
export function onAxis(box: Box, size: number): Box {
  return combine([{ box, x: 0, y: (box.ascent - box.descent) / 2 - AXIS * size }], box.width);
}

/** Moves the two halves of an arrow apart, so that its head keeps its shape. */
export function lengthenArrow(arrow: Box, width: number): Box {
  const longer = width - arrow.width;
  const lines = arrow.lines.map((line) => ({
    ...line,
    points: line.points.map((point) =>
      point.x > arrow.width / 2 ? { ...point, x: point.x + longer } : point,
    ),
  }));
  return { ...arrow, lines, width };
}

/** The box around a result. */
export function frame(content: Box, size: number, hand: Hand): Box {
  const margin = 0.3 * size;
  const right = content.width + 2 * margin;
  const top = -content.ascent - margin;
  const bottom = content.descent + margin;
  const corners = [
    { x: 0, y: top },
    { x: 0, y: bottom },
    { x: right, y: bottom },
    { x: right, y: top },
    { x: 0, y: top },
  ];
  return combine(
    [lineArt([loosePolyline(corners, size, hand)]), { box: content, x: margin, y: 0 }],
    right,
  );
}

/** Where a line through a term starts and ends: 0 is at the top, 1 at the bottom. */
export interface Strike {
  from: number;
  to: number;
}

export function strikeOut(content: Box, strikes: readonly Strike[], size: number, hand: Hand): Box {
  const { width, ascent, descent } = content;
  // Clearly longer than the term, or it could be taken for a part of a letter such as x.
  const margin = 0.22 * size;
  const height = (share: number) => (ascent + descent) * share - ascent + (share - 0.5) * margin;
  const lines = strikes.map(({ from, to }) =>
    looseLine({ x: -margin, y: height(from) }, { x: width + margin, y: height(to) }, size, hand),
  );
  return combine([{ box: content, x: 0, y: 0 }, lineArt(lines)], width);
}
