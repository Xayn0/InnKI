import katex from 'katex';

/**
 * LaTeX as HTML, or null if KaTeX gives up on it. This calls KaTeX directly instead of using
 * rehype-katex, which bundles an older KaTeX whose markup does not match the stylesheet we load.
 *
 * The HTML is safe to insert: KaTeX escapes its input and, without the `trust` option, emits no
 * links or attributes from it.
 */
export function renderFormula(latex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      errorColor: 'var(--danger)',
      strict: 'ignore',
      // Longest rule or space in em, so that a stray \rule{1000em}{1em} cannot blow up the block.
      maxSize: 40,
    });
  } catch {
    // `throwOnError: false` covers syntax errors only.
    return null;
  }
}
