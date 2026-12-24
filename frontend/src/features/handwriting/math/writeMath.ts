/**
 * Writes a formula. KaTeX has understood the LaTeX already and describes the structure as MathML,
 * so this is only the layout, with the proportions of handwriting.
 */
import type { InkColor } from '@/features/canvas/model/types';
import { parseColorToken } from '@/shared/lib/inkColor';
import type { LetterStyle } from '../glyphs/findGlyph';
import { combine, EMPTY_BOX, type Box } from '../layout/box';
import { arrangeGrid, type Alignment } from '../layout/grid';
import { joinPieces, type Piece } from '../layout/pieces';
import { WORD_SPACE, writeText, type TextStyle } from '../layout/writeText';
import type { Hand } from '../pen/Hand';
import { classOfSymbol, DELIMITERS, INTEGRALS, LARGE_OPERATORS, LONG_ARROWS } from './operators';
import {
  accent,
  fraction,
  frame,
  lengthenArrow,
  limits,
  onAxis,
  root,
  scripts,
  startAfter,
  stretch,
  strikeOut,
  type Reach,
  type Strike,
} from './parts';
import { EMPTY_ATOM, gapAtom, writeRow, type Atom } from './row';

export interface MathStyle {
  /** Height of a capital letter. */
  size: number;
  /** Exponents of exponents do not get smaller than this. */
  smallest: number;
  /** On a line of its own, with room for tall fractions and limits. */
  display: boolean;
  /** An exponent or index. Its letters are too small for the curls they have in formulas. */
  isScript?: boolean;
  firm?: boolean;
  color?: InkColor;
}

const SCRIPT_SIZE = 0.66;
const FRACTION_SIZE = { display: 0.95, inline: 0.78 };
const SMALLEST = 0.5;
/** One em of the typeset formula in heights of a capital. */
const EM = 1.4;
/** KaTeX marks the end of a function name such as "sin" with this invisible character. */
const FUNCTION_APPLICATION = '\u2061';
/** The spaces behind commands such as \, and \: relative to the height of a capital. */
const SPACES: Record<string, number> = {
  '\u200a': 0.1,
  '\u2009': 0.24,
  '\u2005': 0.31,
  '\u00a0': WORD_SPACE,
};
/** Follows a space that is meant to be negative. */
const INVISIBLE_SEPARATOR = '\u2063';
const STRIKES: Record<string, Strike> = {
  updiagonalstrike: { from: 1, to: 0 },
  downdiagonalstrike: { from: 0, to: 1 },
  horizontalstrike: { from: 0.5, to: 0.5 },
};
/** Math variants whose letters have a shape of their own. */
const LETTER_STYLES: Record<string, LetterStyle> = {
  'double-struck': 'double-struck',
  script: 'script',
};
const ACCENTS = new Set('^~ˇ˘‾¯ˉ˙¨´`\u20d7→←⏞⏟');

export function mathStyle(
  size: number,
  display: boolean,
  firm?: boolean,
  color?: InkColor,
): MathStyle {
  return { size, smallest: SMALLEST * size, display, firm, color };
}

export function writeMath(node: Element, style: MathStyle, hand: Hand): Box {
  return joinPieces(mathPieces(node, style, hand));
}

/** The formula in pieces, so that a long one can go on in the next line. */
export function mathPieces(node: Element, style: MathStyle, hand: Hand): Piece[] {
  return writeRow(atomsOf(node, style, hand), style.size, hand);
}

/** The atoms of an element. Groups without a meaning of their own are dissolved. */
function atomsOf(node: Element, style: MathStyle, hand: Hand): Atom[] {
  switch (node.localName) {
    case 'math':
    case 'semantics':
      return node.firstElementChild ? atomsOf(node.firstElementChild, style, hand) : [];
    case 'mrow':
    case 'mpadded':
    case 'mtd':
      // In front of an aligned "=", an empty group stands for the left side.
      return node.children.length === 0 ? [EMPTY_ATOM] : atomsOfChildren(node, style, hand);
    case 'mstyle': {
      const display = node.getAttribute('displaystyle');
      const mathcolor = node.getAttribute('mathcolor');
      const color = mathcolor ? parseColorToken(mathcolor) : null;
      const inner = {
        ...style,
        display: display === null ? style.display : display === 'true',
        color: color ?? style.color,
      };
      return atomsOfChildren(node, inner, hand);
    }
    case 'mspace':
      return [gapAtom(EM * (parseFloat(node.getAttribute('width') ?? '') || 0))];
    case 'mtext':
      return textAtoms(node.textContent, style, hand);
    case 'annotation':
      return [];
    case 'mo':
    case 'mi':
      // KaTeX puts a symbol with something above or below it into a token of its own.
      return node.children.length > 0
        ? atomsOfChildren(node, style, hand)
        : [elementAtom(node, style, hand)];
    default:
      return [elementAtom(node, style, hand)];
  }
}

function atomsOfChildren(node: Element, style: MathStyle, hand: Hand): Atom[] {
  const children = [...node.children];
  return children.flatMap((child, index) => {
    // It only says that the name before it is a function.
    if (child.textContent === FUNCTION_APPLICATION) return [];
    const atoms = atomsOf(child, style, hand);
    const isFunction = children[index + 1]?.textContent === FUNCTION_APPLICATION;
    if (isFunction) return atoms.map((atom): Atom => ({ ...atom, kind: 'function' }));
    if (child.getAttribute('fence') !== 'true') return atoms;
    // KaTeX puts what belongs between \left and \right in a group, so the position tells the side.
    const side = index === 0 ? 'open' : index === children.length - 1 ? 'close' : null;
    return side ? atoms.map((atom) => ({ ...atom, kind: side, grows: side })) : atoms;
  });
}

function textAtoms(text: string, style: MathStyle, hand: Hand): Atom[] {
  if (text.includes(INVISIBLE_SEPARATOR)) return [];
  // The capturing group keeps the spaces between the words.
  return text.split(/(\s)/u).flatMap((part): Atom[] => {
    if (part === '') return [];
    if (part.trim() === '') return [gapAtom(SPACES[part] ?? WORD_SPACE)];
    return [{ kind: 'ordinary', write: () => writeText(part, textStyle(style), hand) }];
  });
}

function elementAtom(node: Element, style: MathStyle, hand: Hand): Atom {
  const core = coreOperator(node);
  const symbol = core?.textContent ?? '';
  const isFunction = node.firstElementChild?.textContent.endsWith(FUNCTION_APPLICATION);
  const kind = core ? classOfSymbol(symbol) : isFunction ? 'function' : 'ordinary';
  const isBracket = DELIMITERS.has(symbol) && (kind === 'open' || kind === 'close');
  const grows = INTEGRALS.has(symbol) ? 'integral' : isBracket ? kind : undefined;
  return { kind, grows, write: (reach) => writeElement(node, style, hand, reach) };
}

/** The operator that decides how an element behaves: with its limits, ∑ is still a sum. */
function coreOperator(node: Element): Element | null {
  const base = node.firstElementChild;
  if (node.localName === 'mo' && !base) return node;
  const hasBase = /^(mo|msub|msup|msubsup|munder|mover|munderover)$/.test(node.localName);
  return base && hasBase ? coreOperator(base) : null;
}

/* ------------------------------------------- Elements ------------------------------------------- */

function writeElement(node: Element, style: MathStyle, hand: Hand, reach?: Reach): Box {
  return tint(writeElementBox(node, style, hand, reach), style.color);
}

function writeElementBox(node: Element, style: MathStyle, hand: Hand, reach?: Reach): Box {
  const { size } = style;
  const [first, second, third] = node.children;
  /** Writes a child in the given style. The base passes on how tall it has to be. */
  const write = (child: Element | undefined, childStyle: MathStyle, childReach?: Reach) => {
    if (!child) return EMPTY_BOX;
    return childReach && coreOperator(child)
      ? writeElement(child, childStyle, hand, childReach)
      : writeMath(child, childStyle, hand);
  };
  const small = { ...shrink(style, SCRIPT_SIZE), isScript: true };
  const base = () => write(first, style, reach);

  switch (node.localName) {
    case 'mi':
      return writeText(node.textContent, letterStyle(node, style), hand);
    case 'mo':
      return writeOperator(node.textContent, style, hand, reach);
    case 'mfrac': {
      const inner = shrink(style, style.display ? FRACTION_SIZE.display : FRACTION_SIZE.inline);
      const hasBar = !/^0(\D|$)/.test(node.getAttribute('linethickness') ?? '');
      return fraction(write(first, inner), write(second, inner), hasBar, size, hand);
    }
    case 'msup':
      if (isPrime(second)) return writePrimes(base(), second, style, hand);
      return scripts(base(), { over: write(second, small) }, size, hand);
    case 'msub':
      return scripts(base(), { under: write(second, small) }, size, hand);
    case 'msubsup': {
      const under = write(second, small);
      if (!isPrime(third)) return scripts(base(), { under, over: write(third, small) }, size, hand);
      const primed = writePrimes(base(), third, style, hand);
      return scripts(primed, { under }, size, hand);
    }
    case 'mover':
      if (isAccent(second)) return accent(base(), symbolOf(second), 'above', size, hand);
      return labeled(first, { over: write(second, small) }, base, style, hand);
    case 'munder':
      if (isAccent(second)) return accent(base(), symbolOf(second), 'below', size, hand);
      return labeled(first, { under: write(second, small) }, base, style, hand);
    case 'munderover': {
      const labels = { under: write(second, small), over: write(third, small) };
      return labeled(first, labels, base, style, hand);
    }
    case 'msqrt':
      return root(write(first, style), undefined, size, hand);
    case 'mroot':
      return root(write(first, style), write(second, shrink(style, 0.5)), size, hand);
    case 'mtable':
      return writeTable(node, style, hand);
    case 'menclose':
      return writeEnclosed(node, style, hand);
    case 'mphantom': {
      const hidden = writeChildren(node, style, hand);
      return { ...hidden, lines: [] };
    }
    // Numbers, and whatever else has no structure to show.
    default:
      return node.children.length > 0
        ? writeChildren(node, style, hand)
        : writeText(node.textContent, letterStyle(node, style), hand);
  }
}

function writeChildren(node: Element, style: MathStyle, hand: Hand): Box {
  return joinPieces(writeRow(atomsOfChildren(node, style, hand), style.size, hand));
}

function writeOperator(symbol: string, style: MathStyle, hand: Hand, reach?: Reach): Box {
  const { size } = style;
  if (LARGE_OPERATORS.has(symbol)) {
    const isIntegral = INTEGRALS.has(symbol);
    const height = isIntegral ? (style.display ? 1.7 : 1.25) : style.display ? 1.35 : 1.05;
    const box = onAxis(writeText(symbol, { ...textStyle(style), size: size * height }, hand), size);
    return isIntegral && reach ? stretch(box, reach, size) : box;
  }
  const box = writeText(symbol, textStyle(style), hand);
  return reach && DELIMITERS.has(symbol) ? stretch(box, reach, size) : box;
}

function writePrimes(base: Box, primes: Element | undefined, style: MathStyle, hand: Hand): Box {
  const mark = writeText(symbolOf(primes), textStyle(style), hand);
  const x = startAfter(base, mark, 0.06 * style.size, style.size);
  const y = Math.min(0, style.size - base.ascent);
  return combine([
    { box: base, x: 0, y: 0 },
    { box: mark, x: Math.max(x, base.width - 0.1 * style.size), y },
  ]);
}

/** Limits, labels of braces, and arrows that get as long as what is written on them. */
function labeled(
  baseNode: Element | undefined,
  labels: { over?: Box; under?: Box },
  base: () => Box,
  style: MathStyle,
  hand: Hand,
): Box {
  const { size } = style;
  if (baseNode?.localName !== 'mo' || classOfSymbol(symbolOf(baseNode)) !== 'relation') {
    return limits(base(), labels, size, hand);
  }
  const arrow = base();
  const needed = Math.max(labels.over?.width ?? 0, labels.under?.width ?? 0) + 0.5 * size;
  const isTooShort = LONG_ARROWS.has(symbolOf(baseNode)) && needed > arrow.width;
  return limits(isTooShort ? lengthenArrow(arrow, needed) : arrow, labels, size, hand);
}

function writeTable(node: Element, style: MathStyle, hand: Hand): Box {
  const { size } = style;
  const rows = [...node.children].map((row) =>
    [...row.children].map((cell) => writeMath(cell, { ...style, display: false }, hand)),
  );
  const list = (name: string) => node.getAttribute(name)?.split(' ') ?? [];
  const alignments = list('columnalign');
  const gaps = list('columnspacing');
  const columnLines = list('columnlines');
  const rowLines = list('rowlines');
  const isLine = (value: string | undefined) => value === 'solid' || value === 'dashed';
  const grid = arrangeGrid(
    rows,
    {
      rowGap: 0.42 * size,
      align: (column) => (alignments[column] ?? alignments.at(-1) ?? 'center') as Alignment,
      gap: (column) => EM * size * 0.8 * (parseFloat(gaps[column - 1] ?? gaps.at(-1) ?? '1') || 0),
      hasLineBefore: {
        column: (column) => column > 0 && isLine(columnLines[column - 1]),
        row: (row) => row > 0 && isLine(rowLines[row - 1]),
      },
    },
    size,
    hand,
  );
  return onAxis(grid, size);
}

/** Terms that are struck out because they cancel, and results in a box. */
function writeEnclosed(node: Element, style: MathStyle, hand: Hand): Box {
  const content = writeChildren(node, style, hand);
  const notation = node.getAttribute('notation')?.split(' ') ?? [];
  const strikes = notation.flatMap((name) => STRIKES[name] ?? []);
  return strikes.length > 0
    ? strikeOut(content, strikes, style.size, hand)
    : frame(content, style.size, hand);
}

/* -------------------------------------------- Styles -------------------------------------------- */

function shrink(style: MathStyle, factor: number): MathStyle {
  return { ...style, size: Math.max(style.smallest, style.size * factor), display: false };
}

function tint(box: Box, color?: InkColor): Box {
  if (!color) return box;
  return {
    ...box,
    lines: box.lines.map((line) => (line.color !== undefined ? line : { ...line, color })),
  };
}

function textStyle({ size, firm, color }: MathStyle): TextStyle {
  return { size, firm, color };
}

function letterStyle(node: Element, style: MathStyle): TextStyle {
  const variant = node.getAttribute('mathvariant') ?? '';
  const isCurled = !style.isScript && variant === '' && [...node.textContent].length === 1;
  return {
    size: style.size,
    firm: style.firm || variant.includes('bold'),
    color: style.color,
    letters: LETTER_STYLES[variant] ?? (isCurled ? 'math' : 'text'),
  };
}

function symbolOf(node: Element | undefined): string {
  return node?.textContent ?? '';
}

function isPrime(node: Element | undefined): boolean {
  return /^[′″‴]+$/.test(symbolOf(node));
}

function isAccent(node: Element | undefined): boolean {
  return node?.localName === 'mo' && ACCENTS.has(symbolOf(node));
}
