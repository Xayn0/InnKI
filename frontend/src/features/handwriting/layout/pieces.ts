/** Words and formulas in a row: what a line of writing consists of. */
import { combine, type Box } from './box';

/** Never divided between two lines. */
export interface Piece {
  box: Box;
  /** The space before it. */
  gap: number;
  /** Whether a new line may start with it. */
  breakable: boolean;
  /** Whether it always starts a new line. */
  startsLine?: boolean;
  /** A word in a script such as Arabic, which stands to the left of the one before. */
  isRightToLeft?: boolean;
}

/** All pieces on one line, however long it gets. */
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
