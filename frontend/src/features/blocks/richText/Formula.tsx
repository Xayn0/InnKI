import { renderFormula } from './renderFormula';

interface FormulaProps {
  latex: string;

  display: boolean;
}

export function Formula({ latex, display }: FormulaProps) {
  const html = renderFormula(latex, display);
  if (html === null) return <code>{latex}</code>;
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
