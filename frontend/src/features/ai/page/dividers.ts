/**
 * Finds the lines that the user has drawn to divide the page: long, roughly straight, across the page
 * or down, in one stroke or in several. Lines have many other meanings, so whatever looks like an
 * underline, a fraction bar, the rule of a table, a frame or a part of a drawing is left out. Pure.
 *
 * Everything is worked out for lines across the page. For the others, the strokes are mirrored.
 */
import {
  inflateRect,
  rectBottom,
  rectCenter,
  rectRight,
  rectUnion,
  type ElementId,
  type Point,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';

export interface Divider {
  /** Across the page, or from top to bottom. */
  direction: 'across' | 'down';
  bounds: Rect;
  from: Point;
  to: Point;
  elementIds: ElementId[];
}

/** On which side of a line something is: negative above it or to the left of it. */
export function sideOf({ direction, from, to }: Divider, rect: Rect): number {
  const { x, y } = rectCenter(rect);
  return direction === 'across'
    ? y - from.y - ((to.y - from.y) / (to.x - from.x)) * (x - from.x)
    : x - from.x - ((to.x - from.x) / (to.y - from.y)) * (y - from.y);
}

/* All lengths are in heights of a capital letter, as the user writes them. */

/** Shorter ones could be a minus sign. */
const MIN_PIECE = 1.5;
const MIN_LENGTH = 8;
/** Up to this length, a line close to writing belongs to it, as an underline or a fraction bar. */
const LONG = 16;
/** Up to this length, lines that meet are the rules of a table or the axes of a plot. */
const VERY_LONG = 25;
/** How far a line may climb or fall, as a share of its length. */
const MAX_TILT = 0.15;
/** How far it may bend, plus a share of its length. */
const MAX_BEND = 0.4;
const MAX_BEND_SHARE = 0.03;
/** The gap between two pieces of one line. */
const MAX_BREAK = 2;
/** Writing that is closer than this belongs to a line. */
const CLOSE = 0.8;
/** How far letters may reach over a line without crossing it. */
const OVERLAP = 0.35;
/** One tail of a letter may cross a line for each part of it that is this long. */
const LENGTH_PER_CROSSING = 20;
/** What stands at the end of a line is this close to it, and at least this tall. */
const TOUCHING = 0.6;
const TALL = 1.2;

/** A stroke as drawn, or mirrored. */
interface Trace extends Rect {
  id: ElementId;
  samples: () => Point[];
}

interface Line {
  pieces: Trace[];
  bounds: Rect;
}

/** `letter` is the height of a capital. Only what the user has drawn divides the page. */
export function findDividers(strokes: readonly StrokeElement[], letter: number): Divider[] {
  const drawn = strokes.filter(({ author, groupId }) => author === 'user' && !groupId);
  const across = findLines(drawn.map(asDrawn), letter);
  const down = findLines(drawn.map(mirrored), letter);
  const lines = new Set([...across, ...down].flatMap(({ pieces }) => pieces.map(({ id }) => id)));
  const writing = drawn.filter(({ id }) => !lines.has(id));
  return [
    ...across
      .filter((line) => dividesPage(line, writing.map(boundsOf), down.map(mirrorLine), letter))
      .map((line) => toDivider(line, 'across')),
    ...down
      .filter((line) => dividesPage(line, writing.map(mirrorRect), across.map(mirrorLine), letter))
      .map((line) => toDivider(line, 'down')),
  ];
}

function toDivider({ pieces, bounds }: Line, direction: Divider['direction']): Divider {
  const samples = samplesAlong(pieces);
  const from = samples[0] ?? bounds;
  const to = samples.at(-1) ?? bounds;
  const elementIds = pieces.map(({ id }) => id);
  return direction === 'across'
    ? { direction, bounds, from, to, elementIds }
    : {
        direction,
        bounds: mirrorRect(bounds),
        from: mirrorPoint(from),
        to: mirrorPoint(to),
        elementIds,
      };
}

/* ----------------------------------------- Straight lines --------------------------------------- */

/** Straight lines of some length. Pieces that go on from each other are one line. */
function findLines(traces: readonly Trace[], letter: number): Line[] {
  const lines: Line[] = [];
  const pieces = traces.filter((trace) => isStraight(trace, letter));
  for (const piece of pieces.toSorted((a, b) => a.x - b.x)) {
    const line = lines.find((other) => goesOn(other, piece, letter));
    if (line) {
      line.pieces.push(piece);
      line.bounds = rectUnion([line.bounds, piece]) ?? line.bounds;
    } else {
      lines.push({ pieces: [piece], bounds: boundsOf(piece) });
    }
  }
  return lines.filter(({ bounds }) => bounds.width >= MIN_LENGTH * letter);
}

function isStraight(trace: Trace, letter: number): boolean {
  const { width, height } = trace;
  const maxBend = MAX_BEND * letter + MAX_BEND_SHARE * width;
  if (width < MIN_PIECE * letter || height > MAX_TILT * width + 2 * maxBend) return false;
  const samples = trace.samples();
  const [first, last] = [samples[0], samples.at(-1)];
  // A line drawn back and forth ends near its start.
  if (!first || !last || Math.abs(last.x - first.x) < 0.8 * width) return false;
  const slope = (last.y - first.y) / (last.x - first.x);
  if (Math.abs(slope) > MAX_TILT) return false;
  return samples.every(({ x, y }) => Math.abs(y - first.y - slope * (x - first.x)) <= maxBend);
}

function goesOn({ bounds, pieces }: Line, next: Trace, letter: number): boolean {
  const last = pieces.at(-1) ?? next;
  const gap = next.x - rectRight(bounds);
  const tilt = MAX_TILT * Math.min(last.width, next.width);
  const step = Math.abs(next.y + next.height / 2 - last.y - last.height / 2);
  return Math.abs(gap) <= MAX_BREAK * letter && step <= tilt + letter / 2;
}

/* ------------------------------------------ What it means --------------------------------------- */

/** `down` are the bounds of the lines in the other direction. */
function dividesPage(
  line: Line,
  writing: readonly Rect[],
  down: readonly Rect[],
  letter: number,
): boolean {
  const { bounds } = line;
  const surroundings = inflateRect(bounds, letter);
  const nearby = writing.filter((stroke) => touches(stroke, surroundings));
  const meeting = down.filter((other) => touches(other, surroundings));
  const heightAt = heightsOf(line);
  /** How far a stroke reaches over to the other side, or how far it stays away if negative. */
  const overlap = (stroke: Rect) => {
    const height = heightAt(stroke.x + stroke.width / 2);
    return Math.min(height - stroke.y, rectBottom(stroke) - height);
  };

  const crossings = nearby.filter((stroke) => overlap(stroke) > OVERLAP * letter);
  if (crossings.length > bounds.width / (LENGTH_PER_CROSSING * letter)) return false;
  if (meeting.some((other) => isGrid(bounds, other, letter))) return false;

  // An edge of a graph runs from node to node, and the side of a frame from corner to corner.
  const tall = [...nearby, ...meeting].filter(({ height }) => height >= TALL * letter);
  const isTied = (x: number) => {
    const end = { x, y: heightAt(x), width: 0, height: 0 };
    return tall.some((other) => touches(other, inflateRect(end, TOUCHING * letter)));
  };
  if (isTied(bounds.x) && isTied(rectRight(bounds))) return false;

  if (bounds.width >= LONG * letter) return true;
  const close = nearby.filter((stroke) => overlap(stroke) > -CLOSE * letter);
  // With half a letter on both sides, there are no gaps between the letters of a word.
  const words = close.map((stroke) => inflateRect(stroke, letter / 2));
  return coveredShare(bounds, words) < 0.5;
}

/** Whether two lines that meet belong to a table or a plot. */
function isGrid(across: Rect, down: Rect, letter: number): boolean {
  const areShort = [across.width, down.height].map((length) => length < VERY_LONG * letter);
  // A short line between two columns may end at one across the whole page.
  return areShort.every(Boolean) || (areShort.some(Boolean) && cross(across, down, letter));
}

/** Whether each of two lines goes on on both sides of the other. */
function cross(across: Rect, down: Rect, margin: number): boolean {
  return (
    across.x < down.x - margin &&
    rectRight(across) > rectRight(down) + margin &&
    down.y < across.y - margin &&
    rectBottom(down) > rectBottom(across) + margin
  );
}

/** Whether two rects overlap or touch. One of them can be a line without any thickness. */
function touches(a: Rect, b: Rect): boolean {
  return a.x <= rectRight(b) && b.x <= rectRight(a) && a.y <= rectBottom(b) && b.y <= rectBottom(a);
}

/** The height of a line at any x, also beyond its ends. */
function heightsOf({ pieces }: Line): (x: number) => number {
  const samples = samplesAlong(pieces);
  return (x) => (samples.find((sample) => sample.x >= x) ?? samples.at(-1))?.y ?? 0;
}

function samplesAlong(pieces: readonly Trace[]): Point[] {
  return pieces.flatMap((piece) => piece.samples()).toSorted((a, b) => a.x - b.x);
}

/** Which share of the length of `line` has one of the others above or below it. */
function coveredShare(line: Rect, others: readonly Rect[]): number {
  let covered = 0;
  let end = line.x;
  for (const other of others.toSorted((a, b) => a.x - b.x)) {
    const right = Math.min(rectRight(line), rectRight(other));
    covered += Math.max(0, right - Math.max(end, other.x));
    end = Math.max(end, right);
  }
  return covered / line.width;
}

/* -------------------------------------------- Mirroring ----------------------------------------- */

function asDrawn(stroke: StrokeElement): Trace {
  return { ...boundsOf(stroke), id: stroke.id, samples: () => samplesOf(stroke) };
}

function mirrored(stroke: StrokeElement): Trace {
  const samples = () => samplesOf(stroke).map(mirrorPoint);
  return { ...mirrorRect(stroke), id: stroke.id, samples };
}

function samplesOf({ x, y, points }: StrokeElement): Point[] {
  const samples: Point[] = [];
  for (let index = 0; index + 2 < points.length; index += 3) {
    // In range by the loop condition.
    samples.push({ x: x + points[index]!, y: y + points[index + 1]! });
  }
  return samples;
}

function mirrorPoint({ x, y }: Point): Point {
  return { x: y, y: x };
}

function mirrorLine({ bounds }: Line): Rect {
  return mirrorRect(bounds);
}

function mirrorRect({ x, y, width, height }: Rect): Rect {
  return { x: y, y: x, width: height, height: width };
}

function boundsOf({ x, y, width, height }: Rect): Rect {
  return { x, y, width, height };
}
