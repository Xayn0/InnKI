import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MarkdownErrorBoundary } from './MarkdownErrorBoundary';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MAX_MARKDOWN_DEPTH } from './markdownHelpers';

function renderMarkdown(source: string): HTMLElement {
  return render(<MarkdownRenderer>{source}</MarkdownRenderer>).container;
}

describe('MarkdownRenderer', () => {
  it('renders $$...$$ on its own line as display math', () => {
    const container = renderMarkdown('Thus\n$$x = 1$$\n\n- $$y = 2$$\n- and $$z$$ inline');
    expect(container.querySelectorAll('.katex-display')).toHaveLength(2);
    expect(container.querySelectorAll('.katex')).toHaveLength(3);
  });

  it('renders multi-line display math without a code block around it', () => {
    const container = renderMarkdown('$$\n\\begin{pmatrix} 1 & 2 \\end{pmatrix}\n$$');
    expect(container.querySelector('.katex-display')).toBeInTheDocument();
    expect(container.querySelector('pre')).not.toBeInTheDocument();
  });

  it('renders math inside tables', () => {
    const container = renderMarkdown('| n | f |\n|---|---|\n| 1 | $\\frac{1}{2}$ |');
    expect(container.querySelector('td .katex')).toBeInTheDocument();
  });

  it('shows raw HTML as text', () => {
    const container = renderMarkdown('<img src=x onerror=alert(1)> <b>bold</b>');
    expect(container.querySelector('img, b')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('<b>bold</b>');
  });

  it('never loads images, which could leak canvas content through their URL', () => {
    const container = renderMarkdown('![a diagram](https://evil.example/?q=secret)');
    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('a diagram');
  });

  it('shows broken LaTeX instead of failing', () => {
    expect(renderMarkdown('$\\frac{1$ and more')).toHaveTextContent('and more');
  });

  it('renders safe \\textcolor and \\textcolor[HTML] spans with validated colors', () => {
    const container = renderMarkdown(
      '\\textcolor{red}{hello} \\textcolor[HTML]{E6194B}{world} \\textcolor{red}{**bold**}',
    );
    const spans = container.querySelectorAll('span[data-ink-color]');
    expect(spans).toHaveLength(3);
    expect(spans[0]).toHaveAttribute('data-ink-color', 'ink.red');
    expect((spans[0] as HTMLElement).style.color).toBe('var(--ink-red, var(--ink-default))');
    expect(spans[0]).toHaveTextContent('hello');
    expect(spans[1]).toHaveAttribute('data-ink-color', '#e6194b');
    expect(spans[1]).toHaveStyle({ color: '#e6194b' });
    expect(spans[1]).toHaveTextContent('world');
    expect(spans[2]?.querySelector('strong')).toHaveTextContent('bold');
  });

  it('unwraps unsafe or invalid colors without emitting style attributes', () => {
    const container = renderMarkdown('\\textcolor{red;background:url(x)}{safe}');
    expect(container.querySelector('[data-ink-color], [style]')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('safe');
  });

  it('keeps raw HTML spans as literal text and leaves inline code untouched', () => {
    const container = renderMarkdown('<span style="color:red">hi</span> `\\textcolor{red}{code}`');
    expect(container.querySelector('span[data-ink-color], span[style]')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('<span style="color:red">hi</span>');
    expect(container.querySelector('code')).toHaveTextContent('\\textcolor{red}{code}');
  });

  it('caps deeply nested blockquotes, lists, and formulas while keeping realistic math', () => {
    const quotes = renderMarkdown(`${'> '.repeat(400)}deep`);
    expect(quotes.querySelectorAll('blockquote').length).toBeLessThanOrEqual(MAX_MARKDOWN_DEPTH);
    expect(quotes).toHaveTextContent('deep');

    const nestedList = Array.from({ length: 40 }, (_, i) => `${'  '.repeat(i)}- item`).join('\n');
    const lists = renderMarkdown(nestedList);
    expect(lists.querySelectorAll('ul').length).toBeLessThanOrEqual(MAX_MARKDOWN_DEPTH);
    expect(lists).toHaveTextContent('item');

    const deepFrac = `$${'\\frac{1}{'.repeat(40)}x${'}'.repeat(40)}$`;
    const fracContainer = renderMarkdown(deepFrac);
    expect(fracContainer.querySelector('.katex')).not.toBeInTheDocument();
    expect(fracContainer).toHaveTextContent('\\frac{1}{');

    const cfrac = `$${'\\frac{1}{1+'.repeat(7)}x${'}'.repeat(7)}$`;
    expect(renderMarkdown(cfrac).querySelector('.katex')).toBeInTheDocument();
  });

  it('shows link hosts unless the label matches the URL, and blocks unsafe schemes', () => {
    const container = renderMarkdown(
      [
        '[Full solution](https://evil.example/?notes=secret)',
        'https://bare.example/path',
        '[https://good.example](https://evil.example)',
        '[mail](mailto:hi@example.com)',
        '[run](javascript:alert(1))',
        '[note](#footnote)',
      ].join('\n\n'),
    );
    const links = Array.from(container.querySelectorAll('a'));
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute('title', 'https://evil.example/?notes=secret');
    expect(links[0]).toHaveTextContent('Full solution (evil.example)');
    expect(links[1]).toHaveTextContent(/^https:\/\/bare\.example\/path$/);
    expect(links[2]).toHaveTextContent('https://good.example (evil.example)');
    expect(links[3]).toHaveAttribute('href', 'mailto:hi@example.com');
    expect(container).toHaveTextContent('run');
    expect(container).toHaveTextContent('note');
  });

  it('recovers from render errors when source changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function ThrowOnBad({ value }: { value: string }) {
      if (value === 'bad') throw new Error('boom');
      return <span>{value}</span>;
    }
    const { container, rerender } = render(
      <MarkdownErrorBoundary source="bad">
        <ThrowOnBad value="bad" />
      </MarkdownErrorBoundary>,
    );
    expect(container).toHaveTextContent('bad');
    rerender(
      <MarkdownErrorBoundary source="good">
        <ThrowOnBad value="good" />
      </MarkdownErrorBoundary>,
    );
    expect(container.querySelector('span')).toHaveTextContent('good');
    spy.mockRestore();
  });
});
