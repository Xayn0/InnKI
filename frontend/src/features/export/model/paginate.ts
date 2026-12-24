/**
 * Cuts a draft into pages. Breaks go between lines of writing and around everything else, never through
 * them. Only what is taller than a page is shrunk or, as a last resort, cut. Pure.
 */
import {
  occupiedAreas,
  rectBottom,
  rectUnion,
  writingLines,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';

export interface Page {
  /** World y at the top of the page. */
  top: number;
  /** World height of what the page shows. More than was asked for when its content has to shrink. */
  height: number;
  ids: ElementId[];
  /** Of `ids`, those that go on beyond the page and have to be cut at its edges. */
  cutIds: ElementId[];
}

/** Something that must not be divided between two pages. */
interface Atom {
  y: number;
  height: number;
  ids: ElementId[];
}

interface Band {
  top: number;
  bottom: number;
  atoms: Atom[];
}

/** Lines whose descenders reach into the next one are still two lines. */
const MIN_SHARED = 0.35;
/** A break may move up this far to fall into a wider gap, as a share of the page. */
const MIN_FILL = 0.7;
const WIDER_GAP = 1.5;
/** Shrinking down to this looks better than cutting. */
const MIN_SHRINK = 0.75;

export function paginate(elements: readonly CanvasElement[], pageHeight: number): Page[] {
  // A line drawn down the whole page must not glue everything it passes into one piece.
  const isLong = (element: CanvasElement) =>
    element.type === 'stroke' && element.height > pageHeight;
  const rest = elements.filter((element) => !isLong(element));
  const long = elements.filter(isLong);
  const bands = toBands(atomsOf(rest.length > 0 ? rest : long));
  const pages: Page[] = [];
  for (let start = 0; start < bands.length;) {
    // In range by the loop condition.
    const first = bands[start]!;
    if (first.bottom - first.top > pageHeight) {
      pages.push(...tallPages(first, pageHeight));
      start += 1;
      continue;
    }
    const end = breakBefore(bands, start, pageHeight);
    const ids = bands.slice(start, end).flatMap(({ atoms }) => atoms.flatMap((atom) => atom.ids));
    pages.push({ top: first.top, height: pageHeight, ids, cutIds: [] });
    start = end;
  }
  return rest.length > 0 ? withLongStrokes(pages, long, pageHeight) : pages;
}

function atomsOf(elements: readonly CanvasElement[]): Atom[] {
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const lines = writingLines(strokes).map((line) => ({
    y: line.bounds.y,
    height: line.bounds.height,
    ids: line.strokes.map(({ id }) => id),
  }));
  const others = elements.flatMap((element) => {
    if (element.type === 'stroke') return [];
    const bounds = rectUnion(occupiedAreas(element));
    return bounds ? [{ y: bounds.y, height: bounds.height, ids: [element.id] }] : [];
  });
  return [...lines, ...others];
}

/** Groups what is side by side or on top of each other, such as a picture and the lines beside it. */
function toBands(atoms: readonly Atom[]): Band[] {
  const bands: Band[] = [];
  for (const atom of atoms.toSorted((a, b) => a.y - b.y)) {
    const band = bands.at(-1);
    const shared = band ? band.bottom - atom.y : 0;
    if (
      band &&
      shared > 0 &&
      shared >= MIN_SHARED * Math.min(atom.height, band.bottom - band.top)
    ) {
      band.bottom = Math.max(band.bottom, atom.y + atom.height);
      band.atoms.push(atom);
    } else {
      bands.push({ top: atom.y, bottom: atom.y + atom.height, atoms: [atom] });
    }
  }
  return bands;
}

/** The index of the first band of the next page, for a page that starts with the band at `start`. */
function breakBefore(bands: readonly Band[], start: number, pageHeight: number): number {
  // In range: `start` and everything up to `end` are indices of bands.
  const top = bands[start]!.top;
  let end = start + 1;
  while (end < bands.length && bands[end]!.bottom - top <= pageHeight) end += 1;
  if (end === bands.length) return end;

  const gapBefore = (index: number) => bands[index]!.top - bands[index - 1]!.bottom;
  let best = end;
  for (let index = end - 1; index > start; index -= 1) {
    if (bands[index - 1]!.bottom - top < MIN_FILL * pageHeight) break;
    if (gapBefore(index) > Math.max(gapBefore(best), WIDER_GAP * gapBefore(end))) best = index;
  }
  return best;
}

/** Pages for one band that is taller than a page. */
function tallPages(band: Band, pageHeight: number): Page[] {
  const idsOf = (atoms: readonly Atom[]) => atoms.flatMap((atom) => atom.ids);
  const height = band.bottom - band.top;
  if (height * MIN_SHRINK <= pageHeight) {
    return [{ top: band.top, height, ids: idsOf(band.atoms), cutIds: [] }];
  }
  const pages: Page[] = [];
  for (let top = band.top; top < band.bottom;) {
    const bottom = cutAt(band, top, pageHeight);
    const ids = idsOf(band.atoms.filter((atom) => atom.y < bottom && atom.y + atom.height > top));
    pages.push({ top, height: bottom - top, ids, cutIds: ids });
    top = bottom;
  }
  return pages;
}

/** The lowest place near the end of the page that goes through nothing, or else the very end. */
function cutAt({ atoms, bottom }: Band, top: number, pageHeight: number): number {
  const limit = top + pageHeight;
  if (limit >= bottom) return bottom;
  const isFree = (y: number) => !atoms.some((atom) => atom.y < y && atom.y + atom.height > y);
  const [lowest] = atoms
    .map((atom) => atom.y + atom.height)
    .filter((y) => y <= limit && y >= top + MIN_FILL * pageHeight && isFree(y))
    .toSorted((a, b) => b - a);
  return lowest ?? limit;
}

/** Puts each long stroke on every page it passes, and adds pages for what is left of it. */
function withLongStrokes(
  pages: Page[],
  long: readonly CanvasElement[],
  pageHeight: number,
): Page[] {
  const covered = pages.at(-1);
  const bounds = rectUnion(long);
  if (!covered || !bounds) return pages;
  const all = [...pages];
  for (let top = covered.top + covered.height; top < rectBottom(bounds); top += pageHeight) {
    all.push({ top, height: pageHeight, ids: [], cutIds: [] });
  }
  return all.map((page) => {
    const passing = long.filter((stroke) => passes(stroke, page)).map(({ id }) => id);
    return { ...page, ids: [...page.ids, ...passing], cutIds: [...page.cutIds, ...passing] };
  });
}

function passes({ y, height }: Rect, page: Page): boolean {
  return y < page.top + page.height && y + height > page.top;
}
