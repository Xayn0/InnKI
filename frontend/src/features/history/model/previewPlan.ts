/**
 * Pure planning helpers for rendering a readable preview of a stored scene, whether it is an
 * empty draft, a wide canvas, a tall column of notes, or a multi-page annotated PDF.
 */
import {
  inflateRect,
  occupiedAreas,
  rectsIntersect,
  rectUnion,
  sceneElements,
  type PdfPageElement,
  type Rect,
  type SceneData,
} from '@/features/canvas';

export interface PreviewPage {
  label: string;
  region: Rect;
}

export interface PreviewPlan {
  pages: PreviewPage[];
  /** Default page index: the first page with annotations on a PDF, else 0. */
  initialPage: number;
  summary: string;
}

const PREVIEW_MARGIN = 32;
/** Above this height-to-width ratio, a draft is sliced so ink does not shrink into a thin strip. */
const MAX_ASPECT_RATIO = 2.2;
const SLICE_ASPECT = 1.4;

export function planPreview(scene: SceneData): PreviewPlan {
  const elements = sceneElements(scene);
  if (elements.length === 0) {
    return { pages: [], initialPage: 0, summary: 'Empty page' };
  }

  const pdfPages = elements
    .filter((element): element is PdfPageElement => element.type === 'pdf-page')
    .sort((a, b) => a.pageNumber - b.pageNumber || a.y - b.y);
  const summary = describeElements(elements);

  if (pdfPages.length > 0) {
    const notes = elements.filter((element) => element.type !== 'pdf-page');
    const pages = pdfPages.map((page) => {
      const nearby = notes.filter((note) =>
        occupiedAreas(note).some((area) => rectsIntersect(area, inflateRect(page, 80))),
      );
      const union = rectUnion([page, ...nearby.flatMap(occupiedAreas)]) ?? page;
      return {
        label: `Page ${page.pageNumber} of ${pdfPages.length}`,
        region: inflateRect(union, 16),
      };
    });
    const annotatedIndex = pdfPages.findIndex((page) =>
      notes.some((note) => occupiedAreas(note).some((area) => rectsIntersect(area, page))),
    );
    return {
      pages,
      initialPage: annotatedIndex >= 0 ? annotatedIndex : 0,
      summary,
    };
  }

  const bounds = rectUnion(elements.flatMap(occupiedAreas));
  if (!bounds) return { pages: [], initialPage: 0, summary: 'Empty page' };
  const padded = inflateRect(bounds, PREVIEW_MARGIN);
  const ratio = padded.height / Math.max(padded.width, 1);

  if (ratio <= MAX_ASPECT_RATIO) {
    return {
      pages: [{ label: 'Page 1 of 1', region: padded }],
      initialPage: 0,
      summary,
    };
  }

  const sliceHeight = Math.max(400, Math.round(padded.width * SLICE_ASPECT));
  const pages: PreviewPage[] = [];
  for (let y = padded.y; y < padded.y + padded.height; y += sliceHeight) {
    const height = Math.min(sliceHeight, padded.y + padded.height - y);
    pages.push({
      label: `Part ${pages.length + 1}`,
      region: { x: padded.x, y, width: padded.width, height },
    });
  }
  return {
    pages: pages.map((page, index) => ({ ...page, label: `Part ${index + 1} of ${pages.length}` })),
    initialPage: 0,
    summary,
  };
}

function describeElements(elements: ReturnType<typeof sceneElements>): string {
  let strokes = 0;
  let texts = 0;
  let blocks = 0;
  let images = 0;
  let pdfPages = 0;

  for (const element of elements) {
    if (element.type === 'stroke') strokes += 1;
    else if (element.type === 'text') texts += 1;
    else if (element.type === 'block' || element.type === 'annotation') blocks += 1;
    else if (element.type === 'image') images += 1;
    else if (element.type === 'pdf-page') pdfPages += 1;
  }

  const parts: string[] = [];
  if (pdfPages > 0) parts.push(plural(pdfPages, 'PDF page'));
  if (strokes > 0) parts.push(plural(strokes, 'stroke'));
  if (texts > 0) parts.push(plural(texts, 'text note'));
  if (blocks > 0) parts.push(plural(blocks, 'AI block'));
  if (images > 0) parts.push(plural(images, 'image'));
  return parts.length > 0 ? parts.join(' · ') : 'Empty page';
}

function plural(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}
