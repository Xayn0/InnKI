import { EMPTY_BOX, type Box } from '../layout/box';
import type { Piece } from '../layout/pieces';
import { WORD_SPACE } from '../layout/writeText';
import type { Hand } from '../pen/Hand';
import { gapBetween, isSign, type AtomClass } from './operators';
import { startAfter, type Reach } from './parts';

export interface Atom {
  kind: AtomClass;

  grows?: 'open' | 'close' | 'integral';

  width?: number;
  write(reach?: Reach): Box;
}

export const EMPTY_ATOM: Atom = { kind: 'ordinary', write: () => EMPTY_BOX };

export function gapAtom(width: number): Atom {
  return { kind: 'space', width, write: () => EMPTY_BOX };
}

export function writeRow(symbols: readonly Atom[], size: number, hand: Hand): Piece[] {
  const atoms = withSigns(symbols);
  const boxes = writeAtoms(atoms);
  const pieces: Piece[] = [];
  let previous: { kind: AtomClass; box: Box } | null = null;

  let extra = 0;

  let depth = 0;
  atoms.forEach((atom, index) => {
    if (atom.kind === 'space') {
      extra += (atom.width ?? 0) * size;
      return;
    }
    const box = boxes[index] ?? EMPTY_BOX;
    if (atom.grows === 'close') depth -= 1;
    const wanted = previous ? gapBetween(previous.kind, atom.kind) * size : 0;
    const gap = previous
      ? startAfter(previous.box, box, wanted * (1 + hand.vary(0.2)), size) - previous.box.width
      : 0;
    const afterOperator = previous && /binary|relation|punctuation/.test(previous.kind);
    pieces.push({
      box,
      gap: gap + extra,
      breakable: depth === 0 && (Boolean(afterOperator) || extra >= WORD_SPACE * size * 0.9),
    });
    if (atom.grows === 'open') depth += 1;
    previous = { kind: atom.kind, box };
    extra = 0;
  });
  return pieces;
}

function writeAtoms(atoms: readonly Atom[]): Box[] {
  const boxes = atoms.map((atom) => (atom.grows ? EMPTY_BOX : atom.write()));
  const writeTogether = (indices: readonly number[], from: number, to: number) => {
    const inside = boxes.slice(from, to);
    const reach = {
      ascent: Math.max(0, ...inside.map((box) => box.ascent)),
      descent: Math.max(0, ...inside.map((box) => box.descent)),
    };
    for (const index of indices) boxes[index] = atoms[index]?.write(reach) ?? EMPTY_BOX;
  };

  const open: number[] = [];
  atoms.forEach(({ grows }, index) => {
    if (grows === 'open') open.push(index);
    if (grows !== 'close') return;
    const start = open.pop();

    if (start === undefined) writeTogether([index], 0, index);
    else writeTogether([start, index], start + 1, index);
  });
  for (const index of open) writeTogether([index], index + 1, atoms.length);
  atoms.forEach(({ grows }, index) => {
    if (grows !== 'integral') return;
    const end = atoms.findIndex((atom, other) => other > index && atom.kind === 'relation');
    writeTogether([index], index + 1, end === -1 ? atoms.length : end);
  });
  return boxes;
}

function withSigns(atoms: readonly Atom[]): Atom[] {
  let before: AtomClass | null = null;
  return atoms.map((atom) => {
    const isLoneSign = atom.kind === 'binary' && isSign(before);
    const kind = isLoneSign ? 'ordinary' : atom.kind;
    if (kind !== 'space') before = kind;
    return isLoneSign ? { ...atom, kind } : atom;
  });
}
