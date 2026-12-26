import { rectBottom, rectRight, rectUnion } from '@/features/canvas/model/geometry';
import type { Rect } from '@/features/canvas/model/types';

export interface TextFragment {
  text: string;

  bounds: Rect;
}

interface TextBlock {
  text: string;
  bounds: Rect;
}

const SAME_LINE_TOLERANCE = 0.5;

const WORD_GAP = 0.15;

const BLOCK_GAP = 1.5;

export function layoutText(fragments: readonly TextFragment[]): string {
  const lines = joinFragments(fragments, isSameLine, wordSeparator);
  const blocks = joinFragments(lines, isSameBlock, () => '\n');
  return inReadingOrder(blocks)
    .map((block) => block.text)
    .join('\n\n');
}

function joinFragments(
  fragments: readonly TextFragment[],
  belongsTogether: (previous: TextFragment, next: TextFragment) => boolean,
  separator: (previous: TextFragment, next: TextFragment) => string,
): TextBlock[] {
  const joined: TextBlock[] = [];
  let previous: TextFragment | undefined;
  for (const fragment of fragments) {
    const current = joined.at(-1);
    if (previous && current && belongsTogether(previous, fragment)) {
      current.text += separator(previous, fragment) + fragment.text;
      current.bounds = rectUnion([current.bounds, fragment.bounds]) ?? current.bounds;
    } else {
      joined.push({ ...fragment });
    }
    previous = fragment;
  }
  return joined;
}

function isSameLine({ bounds: a }: TextFragment, { bounds: b }: TextFragment): boolean {
  const tolerance = Math.max(a.height, b.height) * SAME_LINE_TOLERANCE;
  return Math.abs(rectBottom(a) - rectBottom(b)) < tolerance;
}

function wordSeparator(previous: TextFragment, next: TextFragment): string {
  if (/\s$/.test(previous.text) || /^\s/.test(next.text)) return '';
  const gap = next.bounds.x - rectRight(previous.bounds);
  return gap > next.bounds.height * WORD_GAP ? ' ' : '';
}

function isSameBlock({ bounds: a }: TextFragment, { bounds: b }: TextFragment): boolean {
  const gap = Math.max(b.y - rectBottom(a), a.y - rectBottom(b));
  return gap <= Math.max(a.height, b.height) * BLOCK_GAP;
}

function inReadingOrder(blocks: readonly TextBlock[]): TextBlock[] {
  const ordered: TextBlock[] = [];
  for (const block of blocks) {
    const index = ordered.findIndex((placed) => isAboveInSameColumn(block.bounds, placed.bounds));
    ordered.splice(index === -1 ? ordered.length : index, 0, block);
  }
  return ordered;
}

function isAboveInSameColumn(a: Rect, b: Rect): boolean {
  return rectBottom(a) <= b.y && a.x < rectRight(b) && b.x < rectRight(a);
}
