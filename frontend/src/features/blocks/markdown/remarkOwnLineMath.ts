/**
 * Remark plugin: `$$x$$` alone on a line becomes display math.
 *
 * remark-math only treats `$$` as display math when the dollars sit on their own lines. Models
 * write `$$x$$` on one line instead, which would otherwise render small and inline.
 */
interface MathNode {
  type: string;
  children?: MathNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: { hProperties?: { className?: string[] } };
}

/** What may precede the formula on its line: indentation and list or quote markers. */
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
