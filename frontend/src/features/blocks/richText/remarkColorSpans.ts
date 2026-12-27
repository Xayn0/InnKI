import { parseColorToken } from '@/shared/lib/inkColor';

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const SKIP_TYPES = new Set(['code', 'inlineCode', 'math', 'inlineMath']);
const INLINE_COLOR = /\\textcolor(?:\s*(\[html\]))?\s*\{([^{}]+)\}\s*\{([^{}]+)\}/gi;
const OPEN_COLOR = /\\textcolor(?:\s*(\[html\]))?\s*\{([^{}]+)\}\s*\{([^}]*)$/i;

export function remarkColorSpans() {
  return (tree: MdNode) => transformNode(tree);
}

function transformNode(node: MdNode): void {
  if (SKIP_TYPES.has(node.type) || !node.children) return;
  for (const child of node.children) transformNode(child);
  node.children = transformChildren(node.children);
}

function transformChildren(children: readonly MdNode[]): MdNode[] {
  const result: MdNode[] = [];
  let index = 0;
  while (index < children.length) {
    const child = children[index]!;
    if (child.type === 'text' && child.value !== undefined) {
      const wrapped = tryCrossNodeWrap(children, index);
      if (wrapped) {
        result.push(...wrapped.nodes);
        index = wrapped.nextIndex;
        continue;
      }
      result.push(...splitTextColors(child.value));
    } else {
      result.push(child);
    }
    index += 1;
  }
  return result;
}

function tryCrossNodeWrap(
  children: readonly MdNode[],
  startIndex: number,
): { nodes: MdNode[]; nextIndex: number } | null {
  const starter = children[startIndex]!;
  const text = starter.value ?? '';
  const open = OPEN_COLOR.exec(text);
  if (!open) return null;

  let closeIndex = -1;
  let closeOffset = -1;
  let depth = 1;
  const openText = open[3] ?? '';
  for (const ch of openText) {
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
  }
  for (let i = startIndex + 1; i < children.length; i += 1) {
    const candidate = children[i]!;
    if (candidate.type === 'text' && candidate.value !== undefined) {
      for (let j = 0; j < candidate.value.length; j += 1) {
        const ch = candidate.value[j];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            closeIndex = i;
            closeOffset = j;
            break;
          }
        }
      }
      if (closeIndex !== -1) break;
    }
  }
  if (closeIndex === -1) return null;

  const before = text.slice(0, open.index);
  const rawInner: MdNode[] = [];
  if (openText) rawInner.push({ type: 'text', value: openText });
  rawInner.push(...children.slice(startIndex + 1, closeIndex));
  const closer = children[closeIndex]!;
  const closerBefore = (closer.value ?? '').slice(0, closeOffset);
  const closerAfter = (closer.value ?? '').slice(closeOffset + 1);
  if (closerBefore) rawInner.push({ type: 'text', value: closerBefore });
  const inner = transformChildren(rawInner);

  const nodes: MdNode[] = [];
  if (before) nodes.push(...splitTextColors(before));
  const inkColor = resolveColor(Boolean(open[1]), open[2] ?? '');
  if (inkColor) nodes.push(colorSpan(inkColor, inner));
  else nodes.push(...inner);
  if (closerAfter) nodes.push(...splitTextColors(closerAfter));
  return { nodes, nextIndex: closeIndex + 1 };
}

function splitTextColors(text: string): MdNode[] {
  const nodes: MdNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_COLOR)) {
    const start = match.index;
    if (start > cursor) nodes.push({ type: 'text', value: text.slice(cursor, start) });
    const content = match[3] ?? '';
    const inkColor = resolveColor(Boolean(match[1]), match[2] ?? '');
    if (inkColor) nodes.push(colorSpan(inkColor, [{ type: 'text', value: content }]));
    else nodes.push({ type: 'text', value: content });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) nodes.push({ type: 'text', value: text.slice(cursor) });
  return nodes;
}

function resolveColor(isHtmlModel: boolean, raw: string): string | null {
  const trimmed = raw.trim();
  const normalized = isHtmlModel && !trimmed.startsWith('#') ? `#${trimmed}` : trimmed;
  return parseColorToken(normalized);
}

function colorSpan(inkColor: string, children: MdNode[]): MdNode {
  return {
    type: 'colorSpan',
    data: { hName: 'span', hProperties: { 'data-ink-color': inkColor } },
    children,
  };
}
