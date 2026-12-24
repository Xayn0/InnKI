/**
 * Tells whether the lines of a Markdown text are meant to stay as they are, as in a poem or a program,
 * or may be wrapped anywhere, as in a paragraph. Pure.
 */

/** Lines of verse and of short lists are rarely longer, and lines of wrapped prose rarely shorter. */
const MAX_VERSE_LINE = 60;
/** Fenced code and hard line breaks. */
const HARD_BREAK = /```| {2}\n|\\\n|<br\s*\/?>/i;
/** Tables, code and display formulas arrange their lines themselves. */
const OWN_LAYOUT = /^\s*(\||```|~~~)|\$\$/m;
/** The end of a line that Markdown joins with the next one. */
const SOFT_BREAK = /([^\s\\]) ?\n(?=[^\n]*\S)/g;

/** Whether wrapping the lines of a text would spoil it. */
export function hasExplicitLines(markdown: string): boolean {
  return HARD_BREAK.test(markdown) || isVerse(markdown);
}

/** Turns the line breaks of verse into hard ones, because Markdown would join its lines. */
export function keepVerseLines(markdown: string): string {
  return isVerse(markdown) ? markdown.replace(SOFT_BREAK, '$1  \n') : markdown;
}

/** Several short lines, with or without empty ones in between. */
function isVerse(markdown: string): boolean {
  const lines = markdown.split('\n').filter((line) => line.trim() !== '');
  return (
    lines.length > 1 &&
    lines.every((line) => line.trim().length <= MAX_VERSE_LINE) &&
    !OWN_LAYOUT.test(markdown)
  );
}
