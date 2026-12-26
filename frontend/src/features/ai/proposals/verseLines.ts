const MAX_VERSE_LINE = 60;

const HARD_BREAK = /```| {2}\n|\\\n|<br\s*\/?>/i;

const OWN_LAYOUT = /^\s*(\||```|~~~)|\$\$/m;

const SOFT_BREAK = /([^\s\\]) ?\n(?=[^\n]*\S)/g;

export function hasExplicitLines(markdown: string): boolean {
  return HARD_BREAK.test(markdown) || isVerse(markdown);
}

export function keepVerseLines(markdown: string): string {
  return isVerse(markdown) ? markdown.replace(SOFT_BREAK, '$1  \n') : markdown;
}

function isVerse(markdown: string): boolean {
  const lines = markdown.split('\n').filter((line) => line.trim() !== '');
  return (
    lines.length > 1 &&
    lines.every((line) => line.trim().length <= MAX_VERSE_LINE) &&
    !OWN_LAYOUT.test(markdown)
  );
}
