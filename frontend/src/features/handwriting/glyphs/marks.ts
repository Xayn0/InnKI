/**
 * Accents, for letters such as é and for formulas such as x with a hat. They are centered on x = 0, with their
 * lower edge at y = 0, so that they can sit on top of any letter.
 */
import type { GlyphSource } from './parseGlyph';

export const COMBINING_MARKS: Record<string, GlyphSource> = {
  '\u0300': '-9,20 6,3',
  '\u0301': '9,20 -5,3',
  '\u0302': '-13,3 0,17 / 13,4',
  '\u0303': '-16,4 -7,13 2,9 11,5 17,14',
  '\u0304': '-15,8 0,9 16,10',
  '\u0306': '-13,16 -4,5 6,5 14,17',
  '\u0307': '-2,9 1,6',
  '\u0308': '-10,10 -8,6 | 9,11 11,7',
  '\u030a': '1,20 -8,14 -5,4 5,3 9,12 2,20',
  '\u030b': '0,20 -10,3 | 16,20 6,3',
  '\u030c': '-13,16 0,3 / 13,17',
  '\u20d7': '-19,9 0,10 20,11 | 10,18 21,11 / 11,3',
};

/** These hang below the letter, with their upper edge at y = 0. */
export const MARKS_BELOW: Record<string, GlyphSource> = {
  '\u0323': '-2,-8 1,-11',
  '\u0326': '3,-6 2,-14 -4,-22',
  '\u0327': '1,2 -2,-6 8,-12 2,-22 -8,-20',
  '\u0328': '6,2 -1,-8 0,-18 10,-19',
  '\u0331': '-15,-10 0,-9 16,-8',
};

/** These go through the middle of the symbol, which is at y = 0. */
export const MARKS_THROUGH: Record<string, GlyphSource> = {
  '\u0338': '13,40 -13,-40',
};

/** What KaTeX puts above or below a part of a formula. The lower edge is at y = 0 here as well. */
export const FORMULA_ACCENTS: Record<string, GlyphSource> = {
  '^': '0,2 14,18 / 28,3',
  '~': '0,4 9,14 18,10 27,5 35,14',
  ˇ: '0,17 13,3 / 27,18',
  '˘': '0,16 9,5 19,5 28,17',
  '‾': '0,4 20,5 40,5',
  '¯': '0,4 14,5 28,6',
  ˉ: '0,4 14,5 28,6',
  '˙': '0,9 3,6',
  '¨': '0,9 3,6 | 18,10 21,7',
  '´': '14,20 0,4',
  '`': '0,20 14,4',
  '\u20d7': '0,9 19,10 38,11 | 28,19 39,11 / 29,2',
  '→': '0,9 28,10 56,11 | 45,20 57,11 / 46,2',
  '←': '56,9 28,10 1,11 | 12,20 0,11 / 11,2',
  '⏞': '0,0 6,9 22,9 44,9 50,20 / 56,9 78,9 94,9 100,0',
  '⏟': '0,20 6,11 22,11 44,11 50,0 / 56,11 78,11 94,11 100,20',
};
