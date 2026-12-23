import { describe, expect, it } from 'vitest';
import { loadRichText } from '@/features/blocks';
import { renderTextHtml } from './textMarkup';

const richText = await loadRichText();

describe('renderTextHtml', () => {
  it('renders inline math and keeps the text around it', () => {
    const html = renderTextHtml('Let $x^2$ be', richText);
    expect(html).toMatch(/^Let <span class="katex">/);
    expect(html).toMatch(/<\/span> be$/);
  });

  it('leaves prices and stray dollars alone', () => {
    expect(renderTextHtml('from $5 to $6', richText)).toBe('from $5 to $6');
    expect(renderTextHtml('a $ b $ c', richText)).toBe('a $ b $ c');
  });

  it('escapes HTML', () => {
    expect(renderTextHtml('<img onerror=x> & y', richText)).toBe('&lt;img onerror=x&gt; &amp; y');
  });

  it('shows the source of math while the renderer is missing', () => {
    expect(renderTextHtml('Let $x<y$ be', null)).toBe('Let $x&lt;y$ be');
  });

  it('limits the size of what a formula can draw', () => {
    const html = renderTextHtml('$\\rule{99999em}{99999em}$', richText);
    expect(html).toContain('width:40em');
    expect(html).not.toContain('99999em;');
  });

  it('shows broken math instead of failing', () => {
    expect(renderTextHtml('$\\frac{1$', richText)).toContain('\\frac{1');
  });
});
