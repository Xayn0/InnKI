/**
 * Decides which pictures an archive has of a document, so that people can read every letter in them. A small
 * draft is one picture. A large one becomes several parts, which follow the content instead of cutting
 * through lines. Pure.
 */
import {
  clusterStrokes,
  groupIntoRows,
  inflateRect,
  inReadingOrder,
  occupiedAreas,
  rectArea,
  rectBottom,
  rectDistance,
  rectsIntersect,
  rectUnion,
  sceneElements,
  type CanvasElement,
  type PdfPageElement,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { DocumentKind } from '@/services/persistence';
import { clamp } from '@/shared/lib/clamp';

/** The longest side of a picture. */
export const PICTURE_SIDE_PX = 1600;
const MIN_LETTER_PX = 14;
/** In units of the canvas, as everything below. */
const PRINT_HEIGHT = 12;
const WRITING_HEIGHTS = { min: 8, max: 28 };
const EDGE_MARGIN = 16;
/** Limits the time and memory that a very large canvas takes. */
const MAX_PICTURES = 20;
/**
 * How far apart things in the same picture may be, compared to its size. The next one is tried when there
 * would be too many pictures.
 */
const REACHES = [1 / 8, 1 / 4, 1 / 2, 1];

export interface PicturePart {
  bounds: Rect;
  /** Whether the AI made any of its content. */
  hasAi: boolean;
}

/** `hasFile` tells whether a PDF is there. Without it, its pages would be empty. */
export function planDocumentPictures(
  kind: DocumentKind,
  scene: SceneData,
  hasFile: (assetId: string) => boolean,
): PicturePart[] {
  const elements = sceneElements(scene);
  const maxSide = legibleSide(scene);
  const areas = kind === 'pdf' ? planPdf(elements, hasFile, maxSide) : planDraft(elements, maxSide);
  const aiAreas = elements.filter(({ author }) => author === 'ai').flatMap(occupiedAreas);
  return areas.slice(0, MAX_PICTURES).map((bounds) => ({
    bounds,
    hasAi: aiAreas.some((area) => rectsIntersect(area, bounds)),
  }));
}

/** How much of the canvas fits into one picture with letters that are large enough. */
export function legibleSide(scene: SceneData): number {
  const elements = sceneElements(scene);
  const heights = elements
    .filter(({ type }) => type === 'stroke')
    .map(({ height }) => height)
    .toSorted((a, b) => a - b);
  const typical = heights[Math.floor(heights.length / 2)] ?? WRITING_HEIGHTS.max;
  const hasPrint = elements.some(({ type }) => type === 'pdf-page' || type === 'image');
  const letterHeight = hasPrint ? Math.min(typical, PRINT_HEIGHT) : typical;
  const { min, max } = WRITING_HEIGHTS;
  return (PICTURE_SIDE_PX / MIN_LETTER_PX) * clamp(letterHeight, min, max);
}

/** The pages that something is written on. The others can be read in the original. */
export function findAnnotatedPages(
  elements: readonly CanvasElement[],
  hasFile: (assetId: string) => boolean,
): PdfPageElement[] {
  const notes = elements.filter(({ type }) => type !== 'pdf-page');
  return elements
    .filter((element) => element.type === 'pdf-page')
    .filter((page) => hasFile(page.assetId) && notes.some((note) => rectsIntersect(note, page)));
}

function planDraft(elements: readonly CanvasElement[], maxSide: number): Rect[] {
  const content = rectUnion(elements.flatMap(occupiedAreas));
  if (!content) return [];
  if (longestSide(content) <= Math.max(maxSide, PICTURE_SIDE_PX)) {
    return [inflateRect(content, EDGE_MARGIN)];
  }
  const pieces = divideContent(elements, maxSide);
  return sortForReading(joinPieces(pieces, maxSide)).map((sheet) =>
    inflateRect(sheet, EDGE_MARGIN),
  );
}

function planPdf(
  elements: readonly CanvasElement[],
  hasFile: (assetId: string) => boolean,
  maxSide: number,
): Rect[] {
  const pages = findAnnotatedPages(elements, hasFile);
  const besidePages = elements.filter(
    (element) =>
      element.type !== 'pdf-page' && !pages.some((page) => rectsIntersect(element, page)),
  );
  return sortForReading([
    ...pages.map((page) => inflateRect(page, EDGE_MARGIN)),
    ...planDraft(besidePages, maxSide),
  ]);
}

/** Pieces that belong into one picture each, and are not higher than one. */
function divideContent(elements: readonly CanvasElement[], maxSide: number): Rect[] {
  const strokes = elements.filter((element) => element.type === 'stroke');
  const writing = clusterStrokes(strokes).flatMap(({ bounds, elementIds }) => {
    if (bounds.height <= maxSide) return [bounds];
    const ids = new Set(elementIds);
    return divideBetweenLines(
      strokes.filter(({ id }) => ids.has(id)),
      maxSide,
    );
  });
  const others = elements
    .filter(({ type }) => type !== 'stroke')
    .flatMap((element) => rectUnion(occupiedAreas(element)) ?? [])
    .flatMap((bounds) => cutIntoSlices(bounds, maxSide));
  return sortForReading([...writing, ...others]);
}

function divideBetweenLines(strokes: StrokeElement[], maxHeight: number): Rect[] {
  const lines = groupIntoRows(strokes, (stroke) => stroke);
  const pieces: Rect[] = [];
  for (const line of lines.flatMap((members) => rectUnion(members) ?? [])) {
    const last = pieces.at(-1);
    const joined = last ? rectUnion([last, line]) : null;
    if (joined && joined.height <= maxHeight) pieces[pieces.length - 1] = joined;
    else pieces.push(line);
  }
  return pieces;
}

/** For a long text, whose lines are not known here. */
function cutIntoSlices(rect: Rect, maxHeight: number): Rect[] {
  if (rect.height <= maxHeight) return [rect];
  const slices: Rect[] = [];
  for (let { y } = rect; y < rectBottom(rect); y += maxHeight) {
    slices.push({ ...rect, y, height: Math.min(maxHeight, rectBottom(rect) - y) });
  }
  return slices;
}

/** As many pieces in one picture as possible, but no large gaps unless there are too many pictures. */
function joinPieces(pieces: readonly Rect[], maxSide: number): Rect[] {
  let sheets: Rect[] = [];
  for (const reach of REACHES) {
    sheets = joinNearby(pieces, maxSide, reach * maxSide);
    if (sheets.length <= MAX_PICTURES) break;
  }
  return sheets;
}

/** Adds each piece to the sheet that grows the least by it, or begins a new one. */
function joinNearby(pieces: readonly Rect[], maxSide: number, reach: number): Rect[] {
  const sheets: Rect[] = [];
  for (const piece of pieces) {
    const [best] = sheets
      .map((sheet, index) => {
        const joined = rectUnion([sheet, piece]) ?? sheet;
        const distance = rectDistance(sheet, piece);
        return { index, joined, distance, growth: rectArea(joined) - rectArea(sheet) };
      })
      .filter(({ joined, distance }) => distance <= reach && longestSide(joined) <= maxSide)
      .toSorted((a, b) => a.growth - b.growth);
    if (best) sheets[best.index] = best.joined;
    else sheets.push(piece);
  }
  return sheets;
}

function sortForReading(rects: readonly Rect[]): Rect[] {
  return inReadingOrder(rects.map((bounds) => ({ bounds }))).map(({ bounds }) => bounds);
}

function longestSide({ width, height }: Rect): number {
  return Math.max(width, height);
}
