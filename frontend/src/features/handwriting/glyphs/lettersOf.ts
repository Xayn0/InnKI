/** Splits text into what is written in one go. Whatever it contains, every part has a shape. */
import { findGlyph, toGlyph, type Glyph, type LetterStyle } from './findGlyph';
import { traceText } from './traceText';

export interface Letter {
  text: string;
  /** The ways to write it. Empty for a space. */
  glyphs: readonly Glyph[];
}

/** A letter together with the accents that follow it. */
const GRAPHEME = /\P{M}\p{M}*|\p{M}+/gu;
const INVISIBLE = /^\p{Default_Ignorable_Code_Point}+$/u;
const PLACEHOLDER = '□';

const traced = new Map<string, readonly Glyph[]>();

export function lettersOf(text: string, style?: LetterStyle): Letter[] {
  const letters: Letter[] = [];
  /** Kept together, because the letters of scripts such as Arabic are connected. */
  let unknown = '';
  const traceUnknown = () => {
    if (unknown !== '') letters.push({ text: unknown, glyphs: trace(unknown) });
    unknown = '';
  };

  for (const grapheme of text.normalize('NFC').match(GRAPHEME) ?? []) {
    const known = knownLetters(grapheme, style);
    if (known) {
      traceUnknown();
      letters.push(...known);
    } else if (unknown !== '' || !INVISIBLE.test(grapheme)) {
      unknown += grapheme;
    }
  }
  traceUnknown();
  return letters;
}

/** One letter, or several for characters such as ½ that stand for a sequence. */
function knownLetters(grapheme: string, style?: LetterStyle): Letter[] | null {
  if (/\s/.test(grapheme)) return [{ text: ' ', glyphs: [] }];
  const glyphs = findGlyph(grapheme, style);
  if (glyphs) return [{ text: grapheme, glyphs }];
  const plain = grapheme.normalize('NFKD');
  if (plain === grapheme) return null;
  const letters = [...plain].flatMap((character) => knownLetters(character, style) ?? []);
  return letters.length === [...plain].length ? letters : null;
}

function trace(text: string): readonly Glyph[] {
  let glyphs = traced.get(text);
  if (!glyphs) {
    const lines = traceText(text);
    glyphs = lines ? [toGlyph(lines)] : (findGlyph(PLACEHOLDER) ?? []);
    traced.set(text, glyphs);
  }
  return glyphs;
}
