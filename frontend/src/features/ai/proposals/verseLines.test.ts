import { describe, expect, it } from 'vitest';
import { hasExplicitLines, keepVerseLines, stripColorSpans } from './verseLines';

const LINES = ['The page is wide, the lines are few,', 'a box of quiet, drawn in ink.'];
const PROSE =
  'A quiet afternoon settles over the notebook while lines of ink spread gently across the open paper.';

describe('hasExplicitLines', () => {
  it.each([
    ['hard breaks', LINES.join('  \n')],
    ['a poem with single line breaks', LINES.join('\n')],
    ['a poem with empty lines', LINES.join('\n\n')],
    ['a short list', '- apples\n- pears\n- plums'],
    ['a program', `\`\`\`\n${PROSE}\n\`\`\``],
  ])('is true for %s', (_name, markdown) => {
    expect(hasExplicitLines(markdown)).toBe(true);
  });

  it.each([
    ['one short line', 'The page is wide.\n'],
    ['one long paragraph', PROSE],
    ['several long paragraphs', `${PROSE}\n\n${PROSE}`],
    ['a long paragraph under a short line', `Quiet:\n\n${PROSE}`],
    ['a table', '| n | f |\n|---|---|\n| 1 | 2 |'],
    ['a formula', '$$\nx = 1\n$$'],
  ])('is false for %s', (_name, markdown) => {
    expect(hasExplicitLines(markdown)).toBe(false);
  });
});

describe('keepVerseLines', () => {
  it('makes every line break of a poem visible, once', () => {
    const [first = '', second = ''] = LINES;
    const kept = keepVerseLines(`${first}\n${second}\n\n${first}\n${second}`);
    expect(kept).toBe(`${first}  \n${second}\n\n${first}  \n${second}`);
    expect(keepVerseLines(kept)).toBe(kept);
  });

  it('leaves breaks with a backslash and other texts alone', () => {
    const withBackslash = LINES.join('\\\n');
    expect(keepVerseLines(withBackslash)).toBe(withBackslash);
    const wrapped = `${PROSE}\n${PROSE}`;
    expect(keepVerseLines(wrapped)).toBe(wrapped);
  });

  it('strips \\textcolor wrappers before measuring verse line width', () => {
    const coloredPoem = [
      '\\textcolor{red}{The page is wide, the lines are few,}',
      '\\textcolor[html]{#1d4ed8}{\\text{a box} of quiet, drawn in ink.}',
    ].join('\n');
    expect(stripColorSpans(coloredPoem)).toBe(
      'The page is wide, the lines are few,\n\\text{a box} of quiet, drawn in ink.',
    );
    expect(hasExplicitLines(coloredPoem)).toBe(true);
    expect(keepVerseLines(coloredPoem)).toContain('}  \n\\textcolor[html]');
  });
});
