/** Text of graph nodes and edges: SVG text cannot show LaTeX, and its size must be known up front. */
import type { Size } from '@/features/canvas/model/types';
import type { NodeShape } from './types';

export const NODE_FONT_SIZE = 15;
export const EDGE_FONT_SIZE = 13;

const NODE_HEIGHT = 36;
const NODE_PADDING = 11;
const MAX_LABEL_LENGTH = 32;
/** Average character width of the UI font, a little on the wide side. */
const CHARACTER_WIDTH = 0.58;

const SUBSCRIPTS: Record<string, string> = Object.fromEntries(
  [...'0123456789'].map((digit, index) => [digit, '₀₁₂₃₄₅₆₇₈₉'.charAt(index)]),
);

/** Models like to write `$v_1$` even where only plain text works: turn it into `v₁`. */
export function plainLabel(label: string): string {
  const text = label
    .replaceAll('$', '')
    .replace(/_(?:\{(\d+)\}|(\d))/g, (_, group?: string, digit?: string) =>
      [...(group ?? digit ?? '')].map((character) => SUBSCRIPTS[character]).join(''),
    )
    .trim();
  return text.length > MAX_LABEL_LENGTH ? `${text.slice(0, MAX_LABEL_LENGTH - 1)}…` : text;
}

export function nodeShape(label: string): NodeShape {
  const text = plainLabel(label);
  const width = Math.max(NODE_HEIGHT, textWidth(text, NODE_FONT_SIZE) + 2 * NODE_PADDING);
  return { label: text, width, height: NODE_HEIGHT };
}

export function edgeLabelSize(text: string): Size {
  return { width: textWidth(text, EDGE_FONT_SIZE) + 6, height: EDGE_FONT_SIZE + 5 };
}

function textWidth(text: string, fontSize: number): number {
  return text.length * CHARACTER_WIDTH * fontSize;
}
