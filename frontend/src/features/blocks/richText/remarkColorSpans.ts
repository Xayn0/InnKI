import { parseColorToken } from '@/shared/lib/inkColor';

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const SKIP_TYPES = new Set(['code', 'inlineCode', 'math', 'inlineMath']);
const COLOR_HEADER = /\\textcolor(?:\s*(\[html\]))?\s*\{([^{}]+)\}\s*\{/gi;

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
  let nodeIdx = 0;
  let charIdx = 0;

  while (nodeIdx < children.length) {
    const child = children[nodeIdx]!;
    if (child.type !== 'text' || child.value === undefined) {
      result.push(child);
      nodeIdx += 1;
      charIdx = 0;
      continue;
    }

    const text = child.value;
    COLOR_HEADER.lastIndex = charIdx;
    const match = COLOR_HEADER.exec(text);
    if (!match) {
      const rest = text.slice(charIdx);
      if (rest) result.push({ type: 'text', value: rest });
      nodeIdx += 1;
      charIdx = 0;
      continue;
    }

    const before = text.slice(charIdx, match.index);
    if (before) result.push({ type: 'text', value: before });

    const bodyStart = match.index + match[0].length;
    const closing = findMatchingBrace(children, nodeIdx, bodyStart);
    if (!closing) {
      result.push({ type: 'text', value: match[0] });
      charIdx = bodyStart;
      if (charIdx >= text.length) {
        nodeIdx += 1;
        charIdx = 0;
      }
      continue;
    }

    const rawInner = extractInnerNodes(
      children,
      nodeIdx,
      bodyStart,
      closing.nodeIdx,
      closing.charIdx,
    );
    const inner = transformChildren(rawInner);
    const inkColor = resolveColor(Boolean(match[1]), match[2] ?? '');
    if (inkColor) result.push(colorSpan(inkColor, inner));
    else result.push(...inner);

    const closingText = children[closing.nodeIdx]!.value ?? '';
    if (closing.charIdx + 1 < closingText.length) {
      nodeIdx = closing.nodeIdx;
      charIdx = closing.charIdx + 1;
    } else {
      nodeIdx = closing.nodeIdx + 1;
      charIdx = 0;
    }
  }

  return mergeAdjacentText(result);
}

function findMatchingBrace(
  children: readonly MdNode[],
  startNodeIdx: number,
  startCharIdx: number,
): { nodeIdx: number; charIdx: number } | null {
  let depth = 1;
  for (let i = startNodeIdx; i < children.length; i += 1) {
    const candidate = children[i]!;
    if (candidate.type !== 'text' || candidate.value === undefined) continue;
    const value = candidate.value;
    const begin = i === startNodeIdx ? startCharIdx : 0;
    for (let j = begin; j < value.length; j += 1) {
      const ch = value[j];
      if (ch === '\\' && j + 1 < value.length) {
        const next = value[j + 1];
        if (next === '{' || next === '}' || next === '\\') {
          j += 1;
          continue;
        }
      }
      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return { nodeIdx: i, charIdx: j };
      }
    }
  }
  return null;
}

function extractInnerNodes(
  children: readonly MdNode[],
  startNodeIdx: number,
  startCharIdx: number,
  endNodeIdx: number,
  endCharIdx: number,
): MdNode[] {
  if (startNodeIdx === endNodeIdx) {
    const slice = (children[startNodeIdx]!.value ?? '').slice(startCharIdx, endCharIdx);
    return slice ? [{ type: 'text', value: slice }] : [];
  }

  const inner: MdNode[] = [];
  const head = (children[startNodeIdx]!.value ?? '').slice(startCharIdx);
  if (head) inner.push({ type: 'text', value: head });
  for (let i = startNodeIdx + 1; i < endNodeIdx; i += 1) {
    inner.push(children[i]!);
  }
  const tail = (children[endNodeIdx]!.value ?? '').slice(0, endCharIdx);
  if (tail) inner.push({ type: 'text', value: tail });
  return inner;
}

function mergeAdjacentText(nodes: readonly MdNode[]): MdNode[] {
  const merged: MdNode[] = [];
  for (const node of nodes) {
    const prev = merged.at(-1);
    if (
      prev &&
      prev.type === 'text' &&
      node.type === 'text' &&
      prev.value !== undefined &&
      node.value !== undefined
    ) {
      prev.value += node.value;
    } else {
      merged.push(node);
    }
  }
  return merged;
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
