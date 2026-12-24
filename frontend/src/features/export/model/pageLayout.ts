/**
 * Where the content of a document goes in a PDF. A draft is scaled to the width of A4 and cut into
 * pages. The pages of an annotated PDF keep their notes, and what is beside them gets pages of its
 * own, laid out like a draft. Pure.
 */
import {
  capitalHeight,
  inflateRect,
  occupiedAreas,
  rectCenter,
  rectContainsPoint,
  rectUnion,
  type CanvasElement,
  type PdfPageElement,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { paginate, type Page } from './paginate';

/** A4 portrait, in points. */
export const PAGE_WIDTH = 595.28;
export const PAGE_HEIGHT = 841.89;
export const MARGIN = 48;

/** A world unit is a CSS pixel, so this is the size as on screen at 100 %. */
const SCREEN_SIZE = 72 / 96;
/** Height of a capital letter in comfortable handwriting on paper, about 5 mm. */
const COMFORTABLE_CAPITAL = 14;
/** Room for the parts of a stroke and of a note that reach beyond their box. */
const SLACK = 4;

export interface DraftLayout {
  /** Points per world unit, unless a page has to shrink its content. */
  scale: number;
  /** World x at the left margin. */
  left: number;
  pages: Page[];
}

/** Null when there is nothing to put on a page. */
export function layoutDraft(elements: readonly CanvasElement[]): DraftLayout | null {
  const content = contentBounds(elements);
  if (!content) return null;
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const capital = capitalHeight(strokes);
  const comfortable = capital ? COMFORTABLE_CAPITAL / capital : SCREEN_SIZE;
  const scale = Math.min((PAGE_WIDTH - 2 * MARGIN) / content.width, comfortable);
  const pageHeight = (PAGE_HEIGHT - 2 * MARGIN) / scale;
  return { scale, left: content.x, pages: paginate(elements, pageHeight) };
}

/** The scale of one page: smaller than that of the draft if its content is taller than a page. */
export function pageScale({ scale }: DraftLayout, { height }: Page): number {
  return Math.min(scale, (PAGE_HEIGHT - 2 * MARGIN) / height);
}

export function contentBounds(elements: readonly CanvasElement[]): Rect | null {
  const bounds = rectUnion(elements.flatMap(occupiedAreas));
  return bounds && inflateRect(bounds, SLACK);
}

/** Notes belong to the page that their middle is on, which also decides their color on screen. */
export function assignToPages(elements: readonly CanvasElement[]): {
  pages: Array<{ page: PdfPageElement; notes: CanvasElement[] }>;
  beside: CanvasElement[];
} {
  const pages = elements
    .filter((element): element is PdfPageElement => element.type === 'pdf-page')
    .toSorted((a, b) => a.pageNumber - b.pageNumber)
    .map((page) => ({ page, notes: [] as CanvasElement[] }));
  const beside: CanvasElement[] = [];
  for (const element of elements) {
    if (element.type === 'pdf-page') continue;
    const center = rectCenter(element);
    const home = pages.find(({ page }) => rectContainsPoint(page, center));
    if (home) home.notes.push(element);
    else beside.push(element);
  }
  return { pages, beside };
}
