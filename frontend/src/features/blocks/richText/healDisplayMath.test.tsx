import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { healDisplayMath } from './healDisplayMath';
import { MarkdownRenderer } from './MarkdownRenderer';

describe('healDisplayMath', () => {
  it('moves opening and closing $$ of multiline display math onto their own lines', () => {
    expect(healDisplayMath('$$\\begin{pmatrix}\na & b \\\\ c & d\n\\end{pmatrix}$$')).toBe(
      '$$\n\\begin{pmatrix}\na & b \\\\ c & d\n\\end{pmatrix}\n$$',
    );
    expect(healDisplayMath('$$\\begin{aligned}\nr &= 5 \\\\ x &= 1\n\\end{aligned}$$.')).toBe(
      '$$\n\\begin{aligned}\nr &= 5 \\\\ x &= 1\n\\end{aligned}.\n$$',
    );
  });

  it('indents continuation lines inside list items', () => {
    expect(healDisplayMath('- $$\\begin{aligned}\n  a &= b\n  \\end{aligned}$$')).toBe(
      '- $$\n  \\begin{aligned}\n  a &= b\n  \\end{aligned}\n  $$',
    );
  });

  it('leaves single-line, inline, escaped, code, quote, and table lines alone', () => {
    const source = [
      '$$x^2$$',
      'inline $$x$$',
      'escaped \\$$\\begin{aligned}',
      '```',
      '$$\\begin{aligned}',
      'x',
      '\\end{aligned}$$',
      '```',
      '~~~',
      '$$\\begin{aligned}',
      'y',
      '\\end{aligned}$$',
      '~~~',
      '    $$\\begin{aligned}',
      '    z',
      '    \\end{aligned}$$',
      '> $$\\begin{aligned}',
      '> q',
      '> \\end{aligned}$$',
      '| $$\\begin{aligned} |',
    ].join('\n');
    expect(healDisplayMath(source)).toBe(source);
  });

  it('renders formerly broken multiline pmatrix and aligned blocks with zero KaTeX errors', () => {
    const source = [
      '$$\\begin{pmatrix}',
      'a_{11} x_1 + \\dots + a_{1n} x_n = b_1 \\\\ \\vdots \\\\ a_{m1} x_1 + \\dots + a_{mn} x_n = b_n',
      '\\end{pmatrix}$$',
      '',
      '$$\\begin{aligned}',
      'r &= 5 \\\\ x + y &= 10',
      '\\end{aligned}$$',
      '',
      'Following paragraph stays intact.',
    ].join('\n');
    const { container } = render(<MarkdownRenderer>{source}</MarkdownRenderer>);
    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    expect(container.querySelectorAll('.katex-display')).toHaveLength(2);
    expect(container).toHaveTextContent('Following paragraph stays intact.');
  });
});
