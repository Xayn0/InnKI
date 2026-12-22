/**
 * Shrinks content that is too wide for its block: long formulas, big matrices, tables, code.
 *
 * Paper has no scrollbars, so shrinking a formula a little beats hiding half of it. Only the font
 * size changes, which keeps the text crisp and lets the layout follow by itself. Below
 * `minScale` the text would be unreadable, so from there on the element scrolls instead.
 */
const WIDE_CONTENT = '.katex-display, .markdown-table, pre';

/** Returns the smallest scale that was applied; 1 means that everything fit. */
export function fitToWidth(root: HTMLElement, minScale: number): number {
  const elements = [...root.querySelectorAll<HTMLElement>(WIDE_CONTENT), root];
  return Math.min(...elements.map((element) => fitElement(element, minScale)));
}

function fitElement(element: HTMLElement, minScale: number): number {
  element.style.fontSize = '';
  element.style.overflowX = '';
  let scale = 1;
  // Padding and borders do not shrink with the text, so the first guess can be slightly too big.
  for (let attempt = 0; attempt < 3 && overflows(element); attempt++) {
    scale = Math.max(minScale, scale * (element.clientWidth / element.scrollWidth) * 0.995);
    element.style.fontSize = `${scale}em`;
  }
  if (overflows(element)) element.style.overflowX = 'auto';
  return scale;
}

function overflows(element: HTMLElement): boolean {
  // Both values are rounded, so a difference of one pixel means nothing.
  return element.scrollWidth > element.clientWidth + 1;
}
