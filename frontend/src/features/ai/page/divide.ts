/**
 * Divides a page into the parts that belong together: first along the lines that the user has drawn,
 * then along wide gaps between blocks and columns of writing. Both work the same way: the clearest
 * separation comes first, and each side is then divided on its own. Pure.
 */
import {
  rectBottom,
  rectCenter,
  rectRight,
  rectUnion,
  type Limits,
  type Rect,
} from '@/features/canvas';
import { sideOf, type Divider } from './dividers';

/** Things that belong together, and the part of the page that is theirs. */
export interface Part<T> {
  items: T[];
  area: Limits;
}

type Direction = Divider['direction'];

/** A line divides what is on both sides of it if it is at least this long, as a share of the writing. */
const MIN_SPAN = 0.6;

/** Gaps that separate two parts, in heights of a capital letter. */
const BLOCK_GAP = 1.9;
const COLUMN_GAP = 3.5;
/** A gap between blocks is also this many times as wide as the one between two lines. */
const TIMES_LINE_GAP = 1.8;
/** What is lower than this is a remark next to the writing, and not a column. */
const MIN_COLUMN_HEIGHT = 3;

/** Parts from top to bottom and from left to right. Those with nothing on them are left out. */
export function divideByLines<T extends Rect>(
  { items, area }: Part<T>,
  dividers: readonly Divider[],
): Array<Part<T>> {
  const content = rectUnion(items);
  if (!content) return [];
  const [line] = dividers
    .filter(({ bounds }) => contains(area, bounds))
    .map((divider) => ({ divider, span: spanOf(divider, content) }))
    .filter(({ span }) => span >= MIN_SPAN)
    .toSorted((a, b) => b.span - a.span);
  if (!line) return [{ items, area }];
  const { direction, bounds } = line.divider;
  const others = dividers.filter((divider) => divider !== line.divider);
  const isBefore = (item: T) => sideOf(line.divider, item) < 0;
  const [before, after] = splitArea(
    area,
    direction,
    startOf(bounds, direction),
    endOf(bounds, direction),
  );
  return [
    ...divideByLines({ items: items.filter(isBefore), area: before }, others),
    ...divideByLines({ items: items.filter((item) => !isBefore(item)), area: after }, others),
  ];
}

/** `letter` is the height of a capital, and `lineGap` the usual blank space between two lines. */
export function divideByGaps<T extends { bounds: Rect }>(
  { items, area }: Part<T>,
  letter: number,
  lineGap: number,
): Array<Part<T>> {
  const minGap = {
    across: Math.max(BLOCK_GAP * letter, TIMES_LINE_GAP * lineGap),
    down: COLUMN_GAP * letter,
  };
  const [widest] = (['across', 'down'] as const)
    .flatMap((direction) =>
      gapsBetween(items, direction).map((gap) => ({
        ...gap,
        direction,
        width: (gap.end - gap.start) / minGap[direction],
      })),
    )
    .filter(({ width, direction, before, after }) => {
      const areColumns = [before, after].every(
        (part) => heightOf(part) >= MIN_COLUMN_HEIGHT * letter,
      );
      return width >= 1 && (direction === 'across' || areColumns);
    })
    .toSorted((a, b) => b.width - a.width);
  if (!widest) return items.length > 0 ? [{ items, area }] : [];
  // Each part may grow up to where the next one starts.
  const [before, after] = splitArea(area, widest.direction, widest.end, widest.end);
  return [
    ...divideByGaps({ items: widest.before, area: before }, letter, lineGap),
    ...divideByGaps({ items: widest.after, area: after }, letter, lineGap),
  ];
}

/** The blank bands through all of `items`, with what is on both sides of each. */
function gapsBetween<T extends { bounds: Rect }>(items: readonly T[], direction: Direction) {
  const sorted = items.toSorted(
    (a, b) => startOf(a.bounds, direction) - startOf(b.bounds, direction),
  );
  let start = -Infinity;
  return sorted.flatMap(({ bounds }, index) => {
    const end = startOf(bounds, direction);
    const gap = { start, end, before: sorted.slice(0, index), after: sorted.slice(index) };
    start = Math.max(start, endOf(bounds, direction));
    return index > 0 && gap.end > gap.start ? [gap] : [];
  });
}

/** How much of the content a line runs along. */
function spanOf({ direction, bounds }: Divider, content: Rect): number {
  const [from, to, start, end] =
    direction === 'across'
      ? [bounds.x, rectRight(bounds), content.x, rectRight(content)]
      : [bounds.y, rectBottom(bounds), content.y, rectBottom(content)];
  return (Math.min(to, end) - Math.max(from, start)) / Math.max(1, end - start);
}

function splitArea(
  area: Limits,
  direction: Direction,
  end: number,
  start: number,
): [Limits, Limits] {
  return direction === 'across'
    ? [
        { ...area, bottom: end },
        { ...area, top: start },
      ]
    : [
        { ...area, right: end },
        { ...area, left: start },
      ];
}

function contains({ left, top, right, bottom }: Limits, rect: Rect): boolean {
  const { x, y } = rectCenter(rect);
  return x > left && x < right && y > top && y < bottom;
}

function heightOf(items: ReadonlyArray<{ bounds: Rect }>): number {
  return rectUnion(items.map(({ bounds }) => bounds))?.height ?? 0;
}

/* A line across the page divides what is above it from what is below it. */

function startOf(rect: Rect, direction: Direction): number {
  return direction === 'across' ? rect.y : rect.x;
}

function endOf(rect: Rect, direction: Direction): number {
  return direction === 'across' ? rectBottom(rect) : rectRight(rect);
}
