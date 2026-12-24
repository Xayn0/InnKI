import { describe, expect, it } from 'vitest';
import { findGlyph, GLYPH_HEIGHT, type Glyph } from './findGlyph';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const KEYBOARD = '.,:;!?\'"()[]{}<>/\\|-_+=*^~`@#$%&§€°“”„‘’«»–—…';
const ACCENTED = 'äöüÄÖÜßéèêëàâáãåæœøçñíîïìóôõòúûùýÿšžčřğıİłŁđþð';
const GREEK = 'αβγδεζηθικλμνξοπρστυφχψωϕϵϑΓΔΘΛΞΠΣΦΨΩ';
const MATH =
  '−±∓×·⋅÷∘∗≠≤≥≪≫≈∼≃≅≡∝∈∉∋⊂⊃⊆⊇∪∩∧∨¬∅∞∀∃∄∂∇∑∏∫∮∬→←↔⇒⇐⇔↦↑↓∥⊥∠⟨⟩⌊⌋⌈⌉⋯⋮⋱′″ℓℏ⊕⊗∖∣□✓✗∴∵≐∤∦⊲⊳⊴⊵⋉⋊↗↘↙↖↕⇑⇓↪↩⇌';
/** The letters that students need most in these styles. */
const SPECIAL = { script: 'BCFLNOPT', 'double-struck': 'CFHKNPQRZ1' };

function only(glyphs: readonly Glyph[] | null): Glyph {
  if (!glyphs?.[0]) throw new Error('No glyph');
  return glyphs[0];
}

describe('findGlyph', () => {
  it.each([...LETTERS, ...KEYBOARD, ...ACCENTED, ...GREEK, ...MATH])(
    'can write %s',
    (character) => {
      const glyphs = findGlyph(character) ?? [];
      expect(glyphs.length).toBeGreaterThan(0);
      for (const { outline } of glyphs) {
        // Within the room that a line of writing has. A typo in the data would show here.
        expect(outline.top).toBeGreaterThan(-1.4 * GLYPH_HEIGHT);
        expect(outline.bottom).toBeLessThan(0.5 * GLYPH_HEIGHT);
        expect(outline.left).toBeGreaterThan(-0.25 * GLYPH_HEIGHT);
        expect(outline.right).toBeLessThan(1.2 * GLYPH_HEIGHT);
        expect(outline.right).toBeGreaterThan(outline.left);
      }
    },
  );

  it('puts accents on top of the letter, in the place of the dot', () => {
    expect(only(findGlyph('í')).lines).toHaveLength(only(findGlyph('i')).lines.length);
    const [letter, umlaut] = [only(findGlyph('o')), only(findGlyph('ö'))];
    expect(umlaut.lines).toHaveLength(letter.lines.length + 2);
    expect(umlaut.outline.top).toBeLessThan(letter.outline.top);
  });

  it('writes raised and lowered digits small, above and below the line', () => {
    const normal = only(findGlyph('2')).outline;
    const raised = only(findGlyph('²')).outline;
    const lowered = only(findGlyph('₂')).outline;
    expect(raised.bottom - raised.top).toBeLessThan(0.7 * (normal.bottom - normal.top));
    expect(raised.bottom).toBeLessThan(-0.3 * GLYPH_HEIGHT);
    expect(lowered.bottom).toBeGreaterThan(0);
  });

  it('has other shapes for some letters of formulas', () => {
    expect(findGlyph('x', 'math')).not.toBe(findGlyph('x'));
    const doubleStruck = only(findGlyph('R', 'double-struck'));
    expect(doubleStruck.lines.length).toBeGreaterThan(only(findGlyph('R')).lines.length);
  });

  it('draws the box at the end of a proof as an open one', () => {
    for (const box of '■∎◼') expect(findGlyph(box)).toBe(findGlyph('□'));
  });

  it('strikes an arrow through that is not valid', () => {
    const [arrow, struck] = [only(findGlyph('⇒')), only(findGlyph('⇏'))];
    expect(struck.lines).toHaveLength(arrow.lines.length + 1);
    const slash = struck.lines.at(-1)!.points;
    expect(Math.min(...slash.map(({ x }) => x))).toBeGreaterThan(arrow.outline.left);
    expect(Math.max(...slash.map(({ x }) => x))).toBeLessThan(arrow.outline.right);
  });

  it.each(['script', 'double-struck'] as const)('has %s capitals', (style) => {
    for (const letter of 'ABCDEFHKLMNPRT') {
      const glyphs = findGlyph(letter, style);
      expect(glyphs).not.toBeNull();
      if (SPECIAL[style].includes(letter)) expect(glyphs).not.toBe(findGlyph(letter));
    }
  });

  it('does not know what nobody has drawn', () => {
    expect(findGlyph('你')).toBeNull();
  });
});
