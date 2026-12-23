/**
 * Plans which PNG pictures to render for a document so every letter stays legible at the size of
 * the writing. Small drafts produce one picture; large drafts split into reading-order parts that
 * follow the content instead of cutting through lines. Pure.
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

/** Longest side of each exported PNG in pixels. */
export const PICTURE_SIDE_PX = 1600;
/** Minimum pixel height per typical letter so handwriting stays readable. */
const MIN_LETTER_PX = 14;
const PRINT_HEIGHT = 12;
const WRITING_HEIGHTS = { min: 8, max: 28 };
const EDGE_MARGIN = 16;
/** Keeps export time and tablet memory bounded on very large canvases. */
const MAX_PICTURES = 20;
const REACHES = [1 / 8, 1 / 4, 1 / 2, 1];

export interface PicturePart {
  bounds: Rect;
  /** True when at least one AI-authored element appears in this part. */
  hasAi: boolean;
}

/** How much paper fits into one picture in world units while keeping writing legible. */
export function legibleSide(scene: SceneData): number {
  const elements = sceneElements(scene);
  const heights = elements
    .filter(({ type }) => type === 'stroke')
    .map(({ height }) => height)
    .toSorted((a, b) => a - b);
  const typical = heights[Math.floor(heights.length / 2)] ?? WRITING_HEIGHTS.max;
  const hasPrint = elements.some(({ type }) => type === 'pdf-page' || type === 'image');
  const letterHeight = clamp(
    hasPrint ? Math.min(typical, PRINT_HEIGHT) : typical,
    WRITING_HEIGHTS.min,
    WRITING_HEIGHTS.max,
  );
  return (PICTURE_SIDE_PX / MIN_LETTER_PX) * letterHeight;
}

/**
 * Decides the world rectangles to render as PNGs. Drafts cover all content; PDFs cover annotated
 * pages (plus any stray notes outside pages) since the original PDF is already in `files/`.
 */
export function planDocumentPictures(
  kind: DocumentKind,
  scene: SceneData,
  hasFile: (assetId: string) => boolean,
): PicturePart[] {
  const elements = sceneElements(scene);
  if (elements.length === 0) return [];

  const rects =
    kind === 'pdf'
      ? planPdfParts(elements, hasFile, legibleSide(scene))
      : planDraftParts(elements, legibleSide(scene));

  return rects.slice(0, MAX_PICTURES).map((bounds) => ({
    bounds,
    hasAi: elements.some(
      (element) =>
        element.author === 'ai' &&
        occupiedAreas(element).some((area) => rectsIntersect(area, bounds)),
    ),
  }));
}

function planDraftParts(elements: readonly CanvasElement[], maxSide: number): Rect[] {
  const content = rectUnion(elements.flatMap(occupiedAreas));
  if (!content) return [];
  const singleLimit = Math.max(maxSide, PICTURE_SIDE_PX);
  if (longestSide(content) <= singleLimit) return [inflateRect(content, EDGE_MARGIN)];

  const pieces = collectPieces(elements, maxSide);
  const sheets = coverWithSheets(pieces, maxSide);
  return inReadingOrder(sheets).map(({ bounds }) => inflateRect(bounds, EDGE_MARGIN));
}

function planPdfParts(
  elements: readonly CanvasElement[],
  hasFile: (assetId: string) => boolean,
  maxSide: number,
): Rect[] {
  const notes = elements.filter(({ type }) => type !== 'pdf-page');
  if (notes.length === 0) return [];

  const annotatedPages = elements.filter(
    (element): element is PdfPageElement =>
      element.type === 'pdf-page' &&
      hasFile(element.assetId) &&
      notes.some((note) => rectsIntersect(note, element)),
  );
  const strayNotes = notes.filter(
    (note) => !annotatedPages.some((page) => rectsIntersect(note, page)),
  );
  const strayRects = strayNotes.length > 0 ? planDraftParts(strayNotes, maxSide) : [];
  const pageRects = annotatedPages.map((page) => inflateRect(page, EDGE_MARGIN));
  return inReadingOrder([...pageRects, ...strayRects].map((bounds) => ({ bounds }))).map(
    ({ bounds }) => bounds,
  );
}

/** Splits elements into indivisible content pieces that fit within `maxSide` vertically. */
function collectPieces(elements: readonly CanvasElement[], maxSide: number): Rect[] {
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const writing = clusterStrokes(strokes).flatMap((cluster) => {
    if (cluster.bounds.height <= maxSide) return [cluster.bounds];
    const ids = new Set(cluster.elementIds);
    return splitBetweenLines(
      strokes.filter((stroke) => ids.has(stroke.id)),
      maxSide,
    );
  });

  const others = elements.flatMap((element) => {
    if (element.type === 'stroke') return [];
    const bounds = rectUnion(occupiedAreas(element));
    if (!bounds) return [];
    return bounds.height > maxSide ? sliceVertically(bounds, maxSide) : [bounds];
  });

  return inReadingOrder([...writing, ...others].map((bounds) => ({ bounds }))).map(
    ({ bounds }) => bounds,
  );
}

function splitBetweenLines(strokes: StrokeElement[], maxHeight: number): Rect[] {
  const groups: StrokeElement[][] = [];
  let top = -Infinity;
  for (const line of groupIntoRows(strokes, (stroke) => stroke)) {
    const bounds = rectUnion(line);
    if (bounds && rectBottom(bounds) - top <= maxHeight) {
      groups.at(-1)?.push(...line);
    } else {
      groups.push(line);
      top = bounds?.y ?? top;
    }
  }
  return groups.flatMap((group) => {
    const bounds = rectUnion(group);
    return bounds ? [bounds] : [];
  });
}

function sliceVertically(rect: Rect, maxHeight: number): Rect[] {
  const slices: Rect[] = [];
  for (let y = rect.y; y < rectBottom(rect); y += maxHeight) {
    slices.push({
      x: rect.x,
      y,
      width: rect.width,
      height: Math.min(maxHeight, rectBottom(rect) - y),
    });
  }
  return slices;
}

interface Sheet {
  bounds: Rect;
}

function coverWithSheets(pieces: readonly Rect[], maxSide: number): Sheet[] {
  let sheets: Sheet[] = [];
  for (const reach of REACHES) {
    sheets = groupNearby(pieces, maxSide, reach * maxSide);
    if (sheets.length <= MAX_PICTURES) break;
  }
  return sheets;
}

function groupNearby(pieces: readonly Rect[], maxSide: number, reach: number): Sheet[] {
  const sheets: Sheet[] = [];
  for (const piece of pieces) {
    let best: { sheet: Sheet; joined: Rect; growth: number } | null = null;
    for (const sheet of sheets) {
      const joined = rectUnion([sheet.bounds, piece]);
      const isTooFar = rectDistance(sheet.bounds, piece) > reach;
      if (!joined || isTooFar || longestSide(joined) > maxSide) continue;
      const growth = rectArea(joined) - rectArea(sheet.bounds);
      if (!best || growth < best.growth) best = { sheet, joined, growth };
    }
    if (best) best.sheet.bounds = best.joined;
    else sheets.push({ bounds: piece });
  }
  return sheets;
}

function longestSide({ width, height }: Rect): number {
  return Math.max(width, height);
}
