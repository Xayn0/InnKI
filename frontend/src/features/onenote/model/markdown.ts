/** Formatted text and tables from OneNote as Markdown. */
import type { ParsedParagraph, TextRun } from './parsedSection';

/** Wide enough for the marker of a numbered item, so that the next level counts as inside of it. */
const LIST_INDENT = '   ';
const FORMATS = ['bold', 'italic', 'strikethrough', 'math', 'link'] as const;
const SAFE_LINK = /^\s*(https?:\/\/|mailto:)/i;

export function isFormatted(run: TextRun): boolean {
  return FORMATS.some((format) => run[format]);
}

export function paragraphsToMarkdown(paragraphs: readonly ParsedParagraph[]): string {
  const lines: string[] = [];
  /** The indents of the list items that the current one is inside of. */
  let outerItems: number[] = [];
  for (const { runs, heading_level, list_marker, indent } of paragraphs) {
    const content = joinRuns(runs).map(runToMarkdown).join('').trim();
    if (!content) continue;
    if (heading_level !== null || list_marker === null) {
      outerItems = [];
      lines.push(heading_level === null ? content : `${'#'.repeat(heading_level)} ${content}`);
    } else {
      // Only lists count: a list in an indented place would become a block of code.
      outerItems = outerItems.filter((outer) => outer < indent);
      lines.push(`${LIST_INDENT.repeat(outerItems.length)}${list_marker} ${content}`);
      outerItems.push(indent);
    }
  }
  return lines.join('\n\n');
}

/** OneNote also begins a new run where nobody sees a difference, and "**a****b**" is not bold. */
function joinRuns(runs: readonly TextRun[]): TextRun[] {
  const joined: TextRun[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && FORMATS.every((format) => last[format] === run[format])) {
      joined[joined.length - 1] = { ...last, text: last.text + run.text };
    } else {
      joined.push(run);
    }
  }
  return joined;
}

function runToMarkdown({ text, bold, italic, strikethrough, math, link }: TextRun): string {
  if (math && text.trim()) return `$${text.trim()}$`;
  let markdown = text;
  if (italic) markdown = surround(markdown, '*');
  if (bold) markdown = surround(markdown, '**');
  if (strikethrough) markdown = surround(markdown, '~~');
  return link && SAFE_LINK.test(link) ? `[${markdown}](${link})` : markdown;
}

/** Spaces at the ends stay outside, because "**a **" is not bold. */
function surround(text: string, marker: string): string {
  return text.replace(/\S(.*\S)?/s, (words) => marker + words + marker);
}

/** The first row becomes the header. Empty if the table has no columns. */
export function tableToMarkdown(rows: readonly (readonly string[])[]): string {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (columns === 0) return '';
  const toLine = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const [header, ...body] = rows.map((row) =>
    toLine(Array.from({ length: columns }, (_, index) => escapeCell(row[index] ?? ''))),
  );
  const separator = toLine(Array.from({ length: columns }, () => '---'));
  return [header, separator, ...body].join('\n');
}

function escapeCell(text: string): string {
  return text.replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
}
