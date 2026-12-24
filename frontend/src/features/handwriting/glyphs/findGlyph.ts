/** Looks up how to write a character. Shapes are parsed on first use and then kept. */
import type { Point } from '@/features/canvas/model/types';
import { mapLine, type PenLine } from '../pen/line';
import { GREEK } from './greek';
import { DIGITS, LATIN_EXTRAS, LOWERCASE, PUNCTUATION, UPPERCASE } from './latin';
import { findLookalike, type Lookalike } from './lookalikes';
import { COMBINING_MARKS, FORMULA_ACCENTS, MARKS_BELOW, MARKS_THROUGH } from './marks';
import { outlineOf, type Outline } from './outline';
import { parseGlyph, type GlyphSource } from './parseGlyph';
import { DOUBLE_STRUCK, MATH_LETTERS, MATH_SYMBOLS, SCRIPT_LETTERS } from './symbols';

/** Height of a capital in the units of the glyph data. */
export const GLYPH_HEIGHT = 100;

/** One way to write a character, in glyph units and with y pointing down. */
export interface Glyph {
  lines: PenLine[];
  outline: Outline;
}

/**
 * math: a single letter in a formula. double-struck: as in the set of real numbers. script: with
 * loops. accent: what goes above or below something else.
 */
export type LetterStyle = 'text' | 'math' | 'double-struck' | 'script' | 'accent';

const SOURCES: Record<string, GlyphSource> = {
  ...LOWERCASE,
  ...UPPERCASE,
  ...DIGITS,
  ...PUNCTUATION,
  ...LATIN_EXTRAS,
  ...GREEK,
  ...MATH_SYMBOLS,
};

const STYLED: Record<LetterStyle, Record<string, GlyphSource>> = {
  text: {},
  math: MATH_LETTERS,
  'double-struck': DOUBLE_STRUCK,
  script: SCRIPT_LETTERS,
  accent: FORMULA_ACCENTS,
};

/** Size and position of raised and lowered characters. */
const SCRIPT_SCALE = 0.62;
const SCRIPT_SHIFT = { raised: -50, lowered: 22 };

const cache = new Map<string, readonly Glyph[] | null>();

/** The ways to write a character, or null if none is known. */
export function findGlyph(character: string, style: LetterStyle = 'text'): readonly Glyph[] | null {
  const key = `${style}:${character}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const glyphs = lookUp(character, style);
  cache.set(key, glyphs);
  return glyphs;
}

function lookUp(character: string, style: LetterStyle): readonly Glyph[] | null {
  const source = STYLED[style][character] ?? SOURCES[character];
  if (source !== undefined) return [source].flat().map((variant) => toGlyph(parseGlyph(variant)));
  const lookalike = findLookalike(character);
  if (lookalike) return writeInstead(lookalike, style);
  const [base = '', ...marks] = character.normalize('NFD');
  return marks.length > 0 ? withMarks(base, marks, style) : null;
}

function writeInstead({ character, position }: Lookalike, style: LetterStyle) {
  const glyphs = findGlyph(character, style);
  if (!glyphs || position === 'normal') return glyphs;
  const place = ({ x, y }: Point) => ({
    x: x * SCRIPT_SCALE,
    y: y * SCRIPT_SCALE + SCRIPT_SHIFT[position],
  });
  return glyphs.map(({ lines }) => toGlyph(lines.map((line) => mapLine(line, place))));
}

function withMarks(base: string, marks: readonly string[], style: LetterStyle): Glyph[] | null {
  // An accent takes the place of the dot.
  const letter = { i: 'ı', j: 'ȷ' }[base] ?? base;
  const glyphs = findGlyph(letter, style);
  const isKnown = (mark: string) =>
    [COMBINING_MARKS, MARKS_THROUGH, MARKS_BELOW].some((known) => mark in known);
  if (!glyphs || !marks.every(isKnown)) return null;
  return glyphs.map(({ lines, outline }) => {
    const center = (outline.left + outline.right) / 2;
    const middle = (outline.top + outline.bottom) / 2;
    let top = outline.top - 12;
    const added = marks.flatMap((mark) => {
      const above = COMBINING_MARKS[mark];
      const through = MARKS_THROUGH[mark];
      const y = above ? top : through ? middle : 0;
      if (above) top -= 24;
      return [above ?? through ?? MARKS_BELOW[mark] ?? []]
        .flat()
        .flatMap((source) => parseGlyph(source))
        .map((line) => mapLine(line, (point) => ({ x: point.x + center, y: point.y + y })));
    });
    return toGlyph([...lines, ...added]);
  });
}

export function toGlyph(lines: PenLine[]): Glyph {
  return { lines, outline: outlineOf(lines, GLYPH_HEIGHT) };
}
