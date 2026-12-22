import { describe, expect, it } from 'vitest';
import { renderTextHtml } from './textMarkup';

describe('renderTextHtml', () => {
  it('renders inline math and keeps the text around it', () => {
    const html = renderTextHtml('Let $x^2$ be');
    expect(html).toMatch(/^Let <span class="katex">/);
    expect(html).toMatch(/<\/span> be$/);
  });

  it('leaves prices and stray dollars alone', () => {
    expect(renderTextHtml('from $5 to $6')).toBe('from $5 to $6');
    expect(renderTextHtml('a $ b $ c')).toBe('a $ b $ c');
  });

  it('escapes HTML', () => {
    expect(renderTextHtml('<img onerror=x> & y')).toBe('&lt;img onerror=x&gt; &amp; y');
  });

  it('shows broken math instead of failing', () => {
    expect(renderTextHtml('$\\frac{1$')).toContain('\\frac{1');
  });
});
