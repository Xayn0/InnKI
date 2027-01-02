const MAX_VERSE_LINE = 60;

const HARD_BREAK = /```| {2}\n|\\\n|<br\s*\/?>/i;

const OWN_LAYOUT = /^\s*(\||```|~~~)|\$\$/m;

const SOFT_BREAK = /([^\s\\]) ?\n(?=[^\n]*\S)/g;

const COLOR_PREFIX = /\\textcolor(?:\s*\[html\])?\s*\{[^}]+\}\s*\{/gi;

export function hasExplicitLines(markdown: string): boolean {
  return HARD_BREAK.test(markdown) || isVerse(markdown);
}

export function keepVerseLines(markdown: string): string {
  return isVerse(markdown) ? markdown.replace(SOFT_BREAK, '$1  \n') : markdown;
}

export function stripColorSpans(text: string): string {
  let result = text;
  for (;;) {
    COLOR_PREFIX.lastIndex = 0;
    const match = COLOR_PREFIX.exec(result);
    if (!match) return result;
    const bodyStart = match.index + match[0].length;
    let depth = 1;
    let close = -1;
    for (let i = bodyStart; i < result.length; i += 1) {
      const ch = result[i];
      if (ch === '\\' && i + 1 < result.length) {
        const next = result[i + 1];
        if (next === '{' || next === '}' || next === '\\') {
          i += 1;
          continue;
        }
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    if (close === -1) return result;
    result =
      result.slice(0, match.index) + result.slice(bodyStart, close) + result.slice(close + 1);
  }
}

function isVerse(markdown: string): boolean {
  const lines = markdown.split('\n').filter((line) => line.trim() !== '');
  return (
    lines.length > 1 &&
    lines.every((line) => stripColorSpans(line).trim().length <= MAX_VERSE_LINE) &&
    !OWN_LAYOUT.test(markdown)
  );
}
