import { describe, expect, it } from 'vitest';
import { layoutText, type TextFragment } from './layoutText';

/** A 10 unit high fragment whose characters are 5 units wide. `y` is its top edge. */
function at(x: number, y: number, text: string, height = 10): TextFragment {
  return { text, bounds: { x, y, width: text.length * 5, height } };
}

describe('layoutText', () => {
  it('joins fragments on a line and separates words by their gap', () => {
    expect(layoutText([at(0, 0, 'Let'), at(20, 0, 'S'), at(25, 0, 'et')])).toBe('Let Set');
  });

  it('does not double spaces that are part of the text', () => {
    expect(layoutText([at(0, 0, 'Let '), at(23, 0, 'S')])).toBe('Let S');
  });

  it('keeps sub- and superscripts on their line', () => {
    expect(layoutText([at(0, 0, 'x'), at(5, -1, '2', 7), at(12, 0, '= 4')])).toBe('x2 = 4');
  });

  it('breaks lines and separates distant blocks with an empty line', () => {
    const fragments = [at(0, 0, 'Problem 1'), at(0, 14, 'Show that'), at(0, 60, 'Problem 2')];
    expect(layoutText(fragments)).toBe('Problem 1\nShow that\n\nProblem 2');
  });

  it('reads the left column before the right one', () => {
    const fragments = [
      at(100, 0, 'A title across both columns'),
      at(0, 50, 'left top'),
      at(0, 200, 'left bottom'),
      at(200, 50, 'right top'),
      at(200, 200, 'right bottom'),
    ];
    expect(layoutText(fragments).split('\n\n')).toEqual([
      'A title across both columns',
      'left top',
      'left bottom',
      'right top',
      'right bottom',
    ]);
  });

  it('keeps the rows of a table together', () => {
    const fragments = [
      ...[at(0, 0, 'x'), at(100, 0, '1'), at(200, 0, '2')],
      ...[at(0, 14, 'f(x)'), at(100, 14, '3'), at(200, 14, '5')],
    ];
    expect(layoutText(fragments)).toBe('x 1 2\nf(x) 3 5');
  });

  it('moves a footer drawn first and a title drawn last to their place', () => {
    const fragments = [at(0, 500, 'Page 1'), at(0, 100, 'Body'), at(0, 200, 'More'), at(0, 0, 'T')];
    expect(layoutText(fragments)).toBe('T\n\nBody\n\nMore\n\nPage 1');
  });

  it('returns an empty string for a page without text', () => {
    expect(layoutText([])).toBe('');
  });
});
