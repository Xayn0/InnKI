/**
 * Moves opening and closing `$$` of multiline display math onto their own lines before parsing.
 *
 * remark-math drops anything after the opening `$$` as fence metadata and ignores closing `$$`
 * unless it sits alone on its line — swallowing the rest of the document into one red error.
 * Runs in a single O(n) pass with anchored per-line regexes.
 */
const FENCE_LINE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const INDENTED_CODE = /^(?: {4}|\t)/;
const STANDALONE_DOLLARS = /^([ \t]*)\$\$[ \t]*$/;
const OPEN_DISPLAY = /^([ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?)\$\$(.+)$/;
const CLOSE_DISPLAY = /^(.*?)(?<!\\)\$\$([.,;]?)[ \t]*$/;
const UNESCAPED_DISPLAY = /(?<!\\)\$\$/;

export function healDisplayMath(source: string): string {
  const normalized = source.includes('\r\n') ? source.replace(/\r\n/g, '\n') : source;
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;
  let inMath = false;
  let mathIndent = '';

  for (const line of normalized.split('\n')) {
    if (fence !== null) {
      out.push(line);
      const match = FENCE_LINE.exec(line);
      if (
        match?.[1] &&
        match[1][0] === fence.char &&
        match[1].length >= fence.length &&
        line.slice(match[0].length).trim() === ''
      ) {
        fence = null;
      }
      continue;
    }

    if (!inMath) {
      const fenceMatch = FENCE_LINE.exec(line);
      if (fenceMatch?.[1]) {
        fence = { char: fenceMatch[1][0] ?? '`', length: fenceMatch[1].length };
        out.push(line);
        continue;
      }
      const trimmedStart = line.trimStart();
      if (
        INDENTED_CODE.test(line) ||
        trimmedStart.startsWith('>') ||
        trimmedStart.startsWith('|')
      ) {
        out.push(line);
        continue;
      }
      const standalone = STANDALONE_DOLLARS.exec(line);
      if (standalone) {
        inMath = true;
        mathIndent = standalone[1] ?? '';
        out.push(line);
        continue;
      }
      const opened = OPEN_DISPLAY.exec(line);
      const prefix = opened?.[1] ?? '';
      const rest = opened?.[2] ?? '';
      if (opened && rest.trim() !== '' && !UNESCAPED_DISPLAY.test(rest)) {
        const indent = prefix.trim() !== '' ? ' '.repeat(prefix.length) : prefix;
        out.push(`${prefix}$$`);
        out.push(`${indent}${rest.trimStart()}`);
        inMath = true;
        mathIndent = indent;
        continue;
      }
      out.push(line);
      continue;
    }

    if (STANDALONE_DOLLARS.test(line)) {
      inMath = false;
      mathIndent = '';
      out.push(line);
      continue;
    }
    const closed = CLOSE_DISPLAY.exec(line);
    const body = closed?.[1] ?? '';
    const punct = closed?.[2] ?? '';
    if (closed && body.trim() !== '') {
      const trimmedBody = body.trimEnd();
      const indented =
        mathIndent !== '' && !trimmedBody.startsWith(mathIndent)
          ? `${mathIndent}${trimmedBody}`
          : trimmedBody;
      out.push(`${indented}${punct}`);
      out.push(`${mathIndent}$$`);
      inMath = false;
      mathIndent = '';
      continue;
    }
    if (mathIndent !== '' && line.trim() !== '' && !line.startsWith(mathIndent)) {
      out.push(`${mathIndent}${line}`);
    } else {
      out.push(line);
    }
  }

  return out.join('\n');
}
