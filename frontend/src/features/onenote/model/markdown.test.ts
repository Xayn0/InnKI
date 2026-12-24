import { describe, expect, it } from 'vitest';
import { parsedParagraph } from '../testFixtures';
import { paragraphsToMarkdown, tableToMarkdown } from './markdown';
import type { TextRun } from './parsedSection';

function paragraph(...runs: TextRun[]) {
  return paragraphsToMarkdown([parsedParagraph('', { runs })]);
}

function item(text: string, indent: number, marker = '-') {
  return parsedParagraph(text, { indent, list_marker: marker });
}

describe('paragraphsToMarkdown', () => {
  it('writes formats, formulas and safe links', () => {
    expect(
      paragraph(
        { text: 'both', bold: true, italic: true },
        { text: ' and ' },
        { text: 'gone', strikethrough: true },
        { text: ' x+1 ', math: true },
        { text: 'site', link: 'https://example.org' },
        { text: 'page', link: 'onenote:#Page' },
      ),
    ).toBe('***both*** and ~~gone~~$x+1$[site](https://example.org)page');
  });

  it('keeps spaces out of the markers, where they would show the stars', () => {
    expect(paragraph({ text: 'Note: ', bold: true }, { text: 'read this' })).toBe(
      '**Note:** read this',
    );
  });

  it('joins runs of the same format', () => {
    expect(paragraph({ text: 'Theo', bold: true }, { text: 'rem', bold: true })).toBe(
      '**Theorem**',
    );
  });

  it('writes headings', () => {
    expect(paragraphsToMarkdown([parsedParagraph('Sets', { heading_level: 2 })])).toBe('## Sets');
  });

  it('puts list items inside of each other', () => {
    const list = [item('a', 0, '1.'), item('b', 1, '1.'), item('c', 2), item('d', 0, '1.')];
    expect(paragraphsToMarkdown(list)).toBe('1. a\n\n   1. b\n\n      - c\n\n1. d');
  });

  it('begins a list at the left, also in an indented place, where it would become code', () => {
    const list = [parsedParagraph('Rules', { indent: 1 }), item('a', 3), item('b', 4)];
    expect(paragraphsToMarkdown(list)).toBe('Rules\n\n- a\n\n   - b');
  });
});

describe('tableToMarkdown', () => {
  it('escapes pipes and line breaks, and fills up short rows', () => {
    const rows = [['Col A', 'Col | B'], ['Line 1\nLine 2']];
    expect(tableToMarkdown(rows)).toBe(
      '| Col A | Col \\| B |\n| --- | --- |\n| Line 1 Line 2 |  |',
    );
  });

  it('is empty without columns', () => {
    expect(tableToMarkdown([[], []])).toBe('');
  });
});
