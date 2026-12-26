import katex from 'katex';

export const MAX_FORMULA_HTML_DEPTH = 60;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function exceedsTagDepth(html: string, limit: number): boolean {
  let depth = 0;
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor);
    if (start === -1) return false;
    const end = html.indexOf('>', start + 1);
    if (end === -1) return false;
    cursor = end + 1;

    const first = html.charCodeAt(start + 1);

    if (first === 33 || first === 63) continue;
    const isClosing = first === 47;
    if (isClosing) {
      if (depth > 0) depth -= 1;
      continue;
    }

    let nameEnd = start + 1;
    while (nameEnd < end) {
      const code = html.charCodeAt(nameEnd);
      if (code === 32 || code === 9 || code === 10 || code === 13 || code === 47) break;
      nameEnd += 1;
    }
    const tag = html.slice(start + 1, nameEnd).toLowerCase();
    if (!tag || VOID_TAGS.has(tag)) continue;

    let tail = end - 1;
    while (tail > start && html.charCodeAt(tail) <= 32) tail -= 1;
    if (html.charCodeAt(tail) === 47) continue;
    depth += 1;
    if (depth > limit) return true;
  }
  return false;
}

export function renderFormula(latex: string, displayMode: boolean): string | null {
  try {
    const html = katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      errorColor: 'var(--danger)',
      strict: 'ignore',

      maxSize: 40,
    });
    return exceedsTagDepth(html, MAX_FORMULA_HTML_DEPTH) ? null : html;
  } catch {
    return null;
  }
}
