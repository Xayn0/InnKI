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

export const PAGE_WIDTH = 595.28;
export const PAGE_HEIGHT = 841.89;
export const MARGIN = 48;

const SCREEN_SIZE = 72 / 96;

const COMFORTABLE_CAPITAL = 14;

const SLACK = 4;

export interface DraftLayout {
  scale: number;

  left: number;
  pages: Page[];
}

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

export function pageScale({ scale }: DraftLayout, { height }: Page): number {
  return Math.min(scale, (PAGE_HEIGHT - 2 * MARGIN) / height);
}

export function contentBounds(elements: readonly CanvasElement[]): Rect | null {
  const bounds = rectUnion(elements.flatMap(occupiedAreas));
  return bounds && inflateRect(bounds, SLACK);
}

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
