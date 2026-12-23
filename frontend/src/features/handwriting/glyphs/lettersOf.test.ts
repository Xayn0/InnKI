import { afterEach, describe, expect, it, vi } from 'vitest';
import { lettersOf } from './lettersOf';

const texts = (text: string) => lettersOf(text).map((letter) => letter.text);

const UMLAUT = String.fromCodePoint(0x308);
const HAT = String.fromCodePoint(0x302);
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x200b);

describe('lettersOf', () => {
  afterEach(() => vi.restoreAllMocks());

  it('splits text into letters and spaces', () => {
    expect(texts('a b')).toEqual(['a', ' ', 'b']);
    expect(lettersOf(' ')[0]?.glyphs).toEqual([]);
  });

  it('keeps a letter and its accent together, however it is encoded', () => {
    expect(texts(`u${UMLAUT}ber`)).toEqual(['ü', 'b', 'e', 'r']);
    expect(lettersOf(`x${HAT}`)).toHaveLength(1);
  });

  it('spells out characters that stand for several', () => {
    expect(texts('½')).toHaveLength(3);
    expect(texts('ﬁ')).toEqual(['f', 'i']);
  });

  it('ignores characters without a shape', () => {
    expect(texts(`a${ZERO_WIDTH_SPACE}b`)).toEqual(['a', 'b']);
  });

  it('shows a placeholder where not even the browser can draw a character', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const [letter, ...rest] = lettersOf('你好');
    expect(letter?.text).toBe('你好');
    expect(letter?.glyphs[0]?.lines.length).toBeGreaterThan(0);
    expect(rest).toEqual([]);
  });
});
