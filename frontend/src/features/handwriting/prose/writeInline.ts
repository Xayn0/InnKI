import type { InkColor } from '@/features/canvas/model/types';
import { combine, lineArt, type Box } from '../layout/box';
import type { Piece } from '../layout/pieces';
import { WORD_SPACE, writeText } from '../layout/writeText';
import { mathPieces, mathStyle } from '../math/writeMath';
import type { Hand } from '../pen/Hand';
import { looseLine, loosePolyline } from '../pen/shapes';

export interface Writing {
  size: number;
  maxWidth: number;

  lineGap: number;
  hand: Hand;
  firm?: boolean;
  struck?: boolean;
  color?: InkColor;
}

const TOUCHING = 0.18;

const SMALLEST_FORMULA = 0.6;

type Before = 'nothing' | 'space' | 'line';

const CLOSING_PUNCT = /^[.,;:!?)\]}'"»”’]/;

export function writeInline(nodes: Iterable<Node>, writing: Writing): Piece[] {
  const pieces: Piece[] = [];
  let before: Before = 'nothing';
  let prevWasColorSpan = false;
  let prevEndedLower = false;

  const add = (added: readonly Piece[], { size, hand }: Writing, textHint = '') => {
    const [first, ...rest] = added;
    if (!first) return;
    const gap = before === 'nothing' ? TOUCHING : WORD_SPACE * (1 + hand.vary(0.3));
    const breakable = before !== 'nothing';
    pieces.push({ ...first, gap: gap * size, breakable, startsLine: before === 'line' }, ...rest);
    before = 'nothing';
    prevWasColorSpan = false;
    prevEndedLower = /[a-z]$/.test(textHint);
  };

  const visit = (node: Node, current: Writing) => {
    if (node.nodeType === Node.TEXT_NODE) {
      for (const part of (node.textContent ?? '').split(/(\s+)/)) {
        if (part.trim() !== '') add(writeWord(part, current), current, part);
        else if (part !== '' && before === 'nothing') before = 'space';
      }
      return;
    }
    if (!(node instanceof Element)) return;
    const visitChildren = (style: Writing) =>
      node.childNodes.forEach((child) => visit(child, style));

    if (node.classList.contains('katex-display')) {
      before = 'line';
      add(writeFormula(node, true, current), current);
      before = 'line';
      return;
    }
    if (node.classList.contains('katex')) {
      add(writeFormula(node, false, current), current);
      return;
    }
    const inkColor = node.getAttribute('data-ink-color');
    if (inkColor) {
      const nextText = node.textContent ?? '';
      const continuesWord = prevEndedLower && /^[a-z]/.test(nextText);
      if (
        prevWasColorSpan &&
        before === 'nothing' &&
        pieces.length > 0 &&
        !startsWithClosingPunct(node) &&
        !continuesWord
      ) {
        before = 'space';
      }
      const countBefore = pieces.length;
      visitChildren({ ...current, color: inkColor });
      if (pieces.length > countBefore && before === 'nothing') {
        prevWasColorSpan = true;
      }
      return;
    }
    switch (node.localName) {
      case 'br':
        before = 'line';
        prevWasColorSpan = false;
        prevEndedLower = false;
        return;
      case 'strong':
      case 'b':
        visitChildren({ ...current, firm: true });
        return;
      case 'del':
        visitChildren({ ...current, struck: true });
        return;
      case 'input':
        add([checkbox(node.hasAttribute('checked'), current)], current);
        before = 'space';
        return;
      default:
        visitChildren(current);
    }
  };

  for (const node of nodes) visit(node, writing);
  return pieces;
}

function startsWithClosingPunct(node: Element): boolean {
  const text = node.textContent ?? '';
  return CLOSING_PUNCT.test(text);
}

const RIGHT_TO_LEFT = /\p{Script=Arabic}|\p{Script=Hebrew}/u;

function writeWord(word: string, writing: Writing): Piece[] {
  const { size, maxWidth, hand, firm, struck, color } = writing;
  const box = writeText(word, { size, firm, color }, hand);
  const characters = [...word];
  if (box.width > maxWidth && characters.length > 1) {
    const half = Math.ceil(characters.length / 2);
    const [start, end] = [characters.slice(0, half), characters.slice(half)];
    const rest = writeWord(end.join(''), writing);
    return [
      ...writeWord(start.join(''), writing),
      ...rest.map((piece) => ({ ...piece, breakable: true })),
    ];
  }
  return [
    {
      box: struck ? strike(box, size, hand, color) : box,
      gap: 0,
      breakable: false,
      isRightToLeft: RIGHT_TO_LEFT.test(word),
    },
  ];
}

function writeFormula(node: Element, display: boolean, writing: Writing): Piece[] {
  const math = node.querySelector('math');

  if (!math) return writeWord(node.textContent, writing);
  const { size, maxWidth, hand, firm, color } = writing;
  const pieces = mathPieces(math, mathStyle(size, display, firm, color), hand);
  const widest = Math.max(...pieces.map(({ box }) => box.width));
  if (widest <= maxWidth) return pieces;
  const smaller = size * Math.max(SMALLEST_FORMULA, maxWidth / widest);
  return mathPieces(math, mathStyle(smaller, display, firm, color), hand);
}

function strike(box: Box, size: number, hand: Hand, color?: InkColor): Box {
  const y = -0.28 * size;
  const line = {
    ...looseLine({ x: -0.08 * size, y }, { x: box.width + 0.08 * size, y }, size, hand),
    color,
  };
  return combine([{ box, x: 0, y: 0 }, lineArt([line])], box.width);
}

function checkbox(isChecked: boolean, { size, hand }: Writing): Piece {
  const side = 0.62 * size;
  const corners = [
    { x: 0, y: -side },
    { x: 0, y: 0 },
    { x: side, y: 0 },
    { x: side, y: -side },
    { x: 0, y: -side },
  ];
  const frame = lineArt([loosePolyline(corners, size, hand)]);
  const parts = [frame];
  if (isChecked)
    parts.push({ box: writeText('✓', { size: 0.8 * size }, hand), x: 0.1 * size, y: 0 });
  return { box: combine(parts, side), gap: 0, breakable: false };
}
