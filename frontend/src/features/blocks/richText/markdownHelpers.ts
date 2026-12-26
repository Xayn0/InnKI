const WIDE_CONTENT = '.katex-display, .markdown-table, pre';

export function fitToWidth(root: HTMLElement, minScale: number): number {
  const elements = [...root.querySelectorAll<HTMLElement>(WIDE_CONTENT), root];
  return Math.min(...elements.map((element) => fitElement(element, minScale)));
}

function fitElement(element: HTMLElement, minScale: number): number {
  element.style.fontSize = '';
  element.style.overflowX = '';
  let scale = 1;
  for (let attempt = 0; attempt < 3 && overflows(element); attempt++) {
    scale = Math.max(minScale, scale * (element.clientWidth / element.scrollWidth) * 0.995);
    element.style.fontSize = `${scale}em`;
  }
  if (overflows(element)) element.style.overflowX = 'auto';
  return scale;
}

function overflows(element: HTMLElement): boolean {
  return element.scrollWidth > element.clientWidth + 1;
}

export const MAX_MARKDOWN_DEPTH = 20;

interface AstNode {
  type: string;
  value?: string;
  children?: AstNode[];
}

function collectText(root: AstNode): string {
  const parts: string[] = [];
  const stack: AstNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (typeof node.value === 'string') parts.push(node.value);
    if (!node.children) continue;
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      const child = node.children[i];
      if (child) stack.push(child);
    }
  }
  return parts.join('');
}

export function remarkMaxDepth() {
  return (tree: AstNode) => {
    const stack: Array<{ node: AstNode; depth: number }> = [{ node: tree, depth: 0 }];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      const { node, depth } = current;
      const children = node.children;
      if (!children || children.length === 0) continue;
      if (depth >= MAX_MARKDOWN_DEPTH) {
        const text = collectText(node);
        node.children = text ? [{ type: 'text', value: text }] : [];
        continue;
      }
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child) stack.push({ node: child, depth: depth + 1 });
      }
    }
  };
}

interface MathNode {
  type: string;
  children?: MathNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: { hProperties?: { className?: string[] } };
}

const LINE_START = /(^|\n)[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?$/;
const LINE_END = /^[ \t]*[.,;]?[ \t]*(\r?\n|$)/;

export function remarkOwnLineMath() {
  return (tree: MathNode, file: { toString(): string }) => promote(tree, String(file));
}

function promote(node: MathNode, source: string): void {
  if (node.type === 'inlineMath' && isOnOwnLine(node, source)) {
    node.data = { ...node.data, hProperties: { className: ['language-math', 'math-display'] } };
  }
  node.children?.forEach((child) => promote(child, source));
}

function isOnOwnLine(node: MathNode, source: string): boolean {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return false;
  return (
    source.startsWith('$$', start) &&
    LINE_START.test(source.slice(0, start)) &&
    LINE_END.test(source.slice(end))
  );
}
