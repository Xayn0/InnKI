import type { CSSProperties } from 'react';
import { getRichText, type RichText } from '@/features/blocks';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import type { Size } from '../model/types';

const MAX_TEXT_WIDTH = 640;
export const TEXT_LINE_HEIGHT = 1.4;

const INLINE_MATH = /\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;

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

export function measureText(text: string, fontSize: number): Size {
  const probe = document.createElement('div');
  Object.assign(probe.style, textStyle(fontSize), { position: 'fixed', visibility: 'hidden' });
  probe.innerHTML = renderTextHtml(text, getRichText());
  document.body.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { width: Math.ceil(width), height: Math.ceil(height) };
}
