import { combine, type Box } from './box';

export interface Piece {
  box: Box;

  gap: number;

  breakable: boolean;

  startsLine?: boolean;

  isRightToLeft?: boolean;
}

export function joinPieces(pieces: readonly Piece[]): Box {
  let x = 0;
  const parts = pieces.map(({ box, gap }, index) => {
    if (index > 0) x += gap;
    const part = { box, x, y: 0 };
    x += box.width;
    return part;
  });
  return combine(parts, x);
}
