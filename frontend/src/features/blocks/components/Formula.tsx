import katex from 'katex';

interface FormulaProps {
  latex: string;
  /** Centered on its own line, with full-size sums and fractions. */
  display: boolean;
}

/**
 * LaTeX rendered with KaTeX. This calls KaTeX directly instead of using rehype-katex, which bundles
 * an older KaTeX whose markup does not match the stylesheet the app loads.
 */
export function Formula({ latex, display }: FormulaProps) {
  const html = renderFormula(latex, display);
  if (html === null) return <code>{latex}</code>;
  // KaTeX escapes its input and, without the `trust` option, emits no links or attributes from it.
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function renderFormula(latex: string, displayMode: boolean): string | null {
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
