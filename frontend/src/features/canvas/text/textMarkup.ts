import type { CSSProperties } from 'react';
import { getRichText, type RichText } from '@/features/blocks';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import type { Size } from '../model/types';

export const MAX_TEXT_WIDTH = 640;
export const TEXT_LINE_HEIGHT = 1.4;

const MATH_TOKEN =
  /(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$|(?<!\\)\$(?!\s|\$)([^$\n]+?)(?<!\s)(?<!\\)\$(?!\d|\$)/g;

export const TEXT_CONTENT_CLASS = '[&_.katex-display]:my-1';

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
  let trimLeadingNewline = false;
  for (const match of text.matchAll(MATH_TOKEN)) {
    const rawDisplay = match[1];
    const isDisplay = rawDisplay !== undefined;
    const body = isDisplay ? rawDisplay.trim() : (match[2] ?? '');
    const rendered = body.length > 0 && richText ? richText.renderFormula(body, isDisplay) : null;
    let before = text.slice(end, match.index);
    if (trimLeadingNewline) before = before.replace(/^\r?\n/, '');
    if (rendered && isDisplay) before = before.replace(/\r?\n$/, '');
    html += escapeHtml(before);
    html += rendered ?? escapeHtml(match[0]);
    trimLeadingNewline = rendered !== null && isDisplay;
    end = match.index + match[0].length;
  }
  let after = text.slice(end);
  if (trimLeadingNewline) after = after.replace(/^\r?\n/, '');
  return html + escapeHtml(after);
}

export function measureText(text: string, fontSize: number): Size {
  const probe = document.createElement('div');
  probe.className = TEXT_CONTENT_CLASS;
  Object.assign(probe.style, textStyle(fontSize), { position: 'fixed', visibility: 'hidden' });
  probe.innerHTML = renderTextHtml(text, getRichText());
  document.body.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { width: Math.ceil(width), height: Math.ceil(height) };
}
