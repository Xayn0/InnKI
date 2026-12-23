import katex from 'katex';

/**
 * Maximum HTML tag nesting allowed in rendered KaTeX output. Measured in Chromium together with
 * `MAX_MARKDOWN_DEPTH` (20) in `remarkMaxDepth.ts`: both limits add up. Raising either constant
 * requires re-running the browser crash tests in `e2e/security.spec.ts`.
 */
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
    // Comments, doctype or processing instructions.
    if (first === 33 || first === 63) continue;
    const isClosing = first === 47;
    if (isClosing) {
      if (depth > 0) depth -= 1;
      continue;
    }
    // Extract lowercase tag name.
    let nameEnd = start + 1;
    while (nameEnd < end) {
      const code = html.charCodeAt(nameEnd);
      if (code === 32 || code === 9 || code === 10 || code === 13 || code === 47) break;
      nameEnd += 1;
    }
    const tag = html.slice(start + 1, nameEnd).toLowerCase();
    if (!tag || VOID_TAGS.has(tag)) continue;
    // Skip self-closing tags (such as `<path .../>` in SVG).
    let tail = end - 1;
    while (tail > start && html.charCodeAt(tail) <= 32) tail -= 1;
    if (html.charCodeAt(tail) === 47) continue;
    depth += 1;
    if (depth > limit) return true;
  }
  return false;
}

/**
 * LaTeX as HTML, or null if KaTeX gives up on it or nests too deeply for browsers to lay out.
 * This calls KaTeX directly instead of using rehype-katex, which bundles an older KaTeX whose
 * markup does not match the stylesheet we load.
 *
 * The HTML is safe to insert: KaTeX escapes its input and, without the `trust` option, emits no
 * links or attributes from it.
 */
export function renderFormula(latex: string, displayMode: boolean): string | null {
  try {
    const html = katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      errorColor: 'var(--danger)',
      strict: 'ignore',
      // Longest rule or space in em, so that a stray \rule{1000em}{1em} cannot blow up the block.
      maxSize: 40,
    });
    return exceedsTagDepth(html, MAX_FORMULA_HTML_DEPTH) ? null : html;
  } catch {
    // `throwOnError: false` covers syntax errors only.
    return null;
  }
}
