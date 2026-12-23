/**
 * Iterative depth guard for untrusted Markdown ASTs.
 *
 * Deeply nested blockquotes or lists can overflow the parser or crash Chromium's layout engine
 * before React error boundaries ever run. Measured in Chromium together with
 * `MAX_FORMULA_HTML_DEPTH` (60) in `renderFormula.ts`: both limits add up. Raising either
 * constant requires re-running the browser crash tests in `e2e/security.spec.ts`.
 */
export const MAX_MARKDOWN_DEPTH = 20;

interface AstNode {
  type: string;
  value?: string;
  children?: AstNode[];
}

/** Flattens a subtree into plain text without recursion. */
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

/** Remark plugin that collapses any AST content deeper than `MAX_MARKDOWN_DEPTH` to plain text. */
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
