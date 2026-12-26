import {
  inflateRect,
  occupiedAreas,
  rectBottom,
  rectsIntersect,
  rectUnion,
  sceneElements,
  type CanvasElement,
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

  firstShown: number;

  summary: string;
}

const DRAFT_MARGIN = 32;
const PDF_MARGIN = 16;

const PDF_REACH = 80;

const MAX_ASPECT_RATIO = 2.2;
const PART_ASPECT_RATIO = 1.4;
const MIN_PART_HEIGHT = 400;

const NOUNS: Array<[noun: string, types: Array<CanvasElement['type']>]> = [
  ['PDF page', ['pdf-page']],
  ['stroke', ['stroke']],
  ['text note', ['text']],
  ['AI block', ['block', 'annotation']],
  ['image', ['image']],
];

export function planPreview(scene: SceneData): PreviewPlan {
  const elements = sceneElements(scene);
  const pdfPages = elements
    .filter((element) => element.type === 'pdf-page')
    .toSorted((a, b) => a.pageNumber - b.pageNumber || a.y - b.y);
  const plan =
    pdfPages.length > 0
      ? planPdf(
          pdfPages,
          elements.filter(({ type }) => type !== 'pdf-page'),
        )
      : { pages: planDraft(elements), firstShown: 0 };
  return { ...plan, summary: summarize(elements) };
}

function planPdf(pdfPages: PdfPageElement[], notes: CanvasElement[]): Omit<PreviewPlan, 'summary'> {
  const notesIn = (area: Rect) =>
    notes.filter((note) => occupiedAreas(note).some((part) => rectsIntersect(part, area)));
  const pages = pdfPages.map((page) => {
    const areas = notesIn(inflateRect(page, PDF_REACH)).flatMap(occupiedAreas);
    return {
      label: `Page ${page.pageNumber} of ${pdfPages.length}`,
      region: inflateRect(rectUnion([page, ...areas]) ?? page, PDF_MARGIN),
    };
  });
  const firstWithNotes = pdfPages.findIndex((page) => notesIn(page).length > 0);
  return { pages, firstShown: Math.max(0, firstWithNotes) };
}

function planDraft(elements: CanvasElement[]): PreviewPage[] {
  const bounds = rectUnion(elements.flatMap(occupiedAreas));
  if (!bounds) return [];
  const whole = inflateRect(bounds, DRAFT_MARGIN);
  if (whole.height <= whole.width * MAX_ASPECT_RATIO)
    return [{ label: 'Whole page', region: whole }];

  const partHeight = Math.max(MIN_PART_HEIGHT, whole.width * PART_ASPECT_RATIO);
  const count = Math.ceil(whole.height / partHeight);
  return Array.from({ length: count }, (_, index) => {
    const y = whole.y + index * partHeight;
    const height = Math.min(partHeight, rectBottom(whole) - y);
    return { label: `Part ${index + 1} of ${count}`, region: { ...whole, y, height } };
  });
}

function summarize(elements: CanvasElement[]): string {
  const parts = NOUNS.flatMap(([noun, types]) => {
    const count = elements.filter(({ type }) => types.includes(type)).length;
    if (count === 0) return [];
    return [count === 1 ? `1 ${noun}` : `${count} ${noun}s`];
  });
  return parts.join(' · ') || 'Empty page';
}
