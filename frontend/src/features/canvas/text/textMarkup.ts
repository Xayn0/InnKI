/**
 * Typed text on the canvas: plain text with inline math between $...$ rendered by KaTeX.
 * Showing and measuring use the same markup, so a text's stored size matches what is shown, as long
 * as KaTeX is loaded when the text is measured (see TextEditorField).
 */
import type { CSSProperties } from 'react';
import { getRichText, type RichText } from '@/features/blocks';
import type { Size } from '../model/types';

const MAX_TEXT_WIDTH = 640;
export const TEXT_LINE_HEIGHT = 1.4;

/**
 * As in Pandoc, the dollars must hug the formula and no digit may follow the closing one, so
 * that "from $5 to $6" stays plain text.
 */
const INLINE_MATH = /\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;

/** Typography shared by the text on the canvas, the text being edited and the measurement. */
export function textStyle(fontSize: number) {
  return {
    fontSize: `${fontSize}px`,
    lineHeight: String(TEXT_LINE_HEIGHT),
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    width: 'max-content',
    maxWidth: `${MAX_TEXT_WIDTH}px`,
  } satisfies CSSProperties;
}

/** Safe HTML: everything but the rendered formulas is escaped. Without `richText`, math stays text. */
export function renderTextHtml(text: string, richText: RichText | null): string {
  let html = '';
  let end = 0;
  for (const match of text.matchAll(INLINE_MATH)) {
    html += escapeHtml(text.slice(end, match.index));
    html += richText?.renderFormula(match[1] ?? '', false) ?? escapeHtml(match[0]);
    end = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(end));
}

/** Size of the rendered text in world units. */
export function measureText(text: string, fontSize: number): Size {
  const probe = document.createElement('div');
  Object.assign(probe.style, textStyle(fontSize), { position: 'fixed', visibility: 'hidden' });
  probe.innerHTML = renderTextHtml(text, getRichText());
  document.body.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
