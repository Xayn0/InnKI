import { renderFormula } from './renderFormula';

interface FormulaProps {
  latex: string;
  /** Centered on its own line, with full-size sums and fractions. */
  display: boolean;
}

/** A formula in Markdown. Shows its source if it cannot be rendered. */
export function Formula({ latex, display }: FormulaProps) {
  const html = renderFormula(latex, display);
  if (html === null) return <code>{latex}</code>;
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
