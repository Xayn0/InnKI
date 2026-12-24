/**
 * Puts a document into a PDF. A draft becomes A4 pages. Of an annotated PDF, the original pages stay
 * as they are, with the notes drawn on top, so their text remains text.
 */
import { EncryptedPDFError, PDFDocument, type PDFImage } from '@cantoo/pdf-lib';
import {
  sceneElements,
  type CanvasElement,
  type PdfPageElement,
  type SceneData,
} from '@/features/canvas';
import { PdfImportError, readPageTransforms } from '@/features/pdf';
import type { AssetStore } from '@/services/persistence';
import { nextTask } from '@/shared/lib/nextTask';
import { invertMatrix, shiftOrigin, worldToPage } from '../model/matrix';
import {
  assignToPages,
  layoutDraft,
  MARGIN,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pageScale,
  type DraftLayout,
} from '../model/pageLayout';
import { ExportError } from './ExportError';
import { canvasToBlob, loadPicture } from './loadPicture';
import { createPagePainter, type ImageSource } from './paintPage';
import { createContentRenderer, hasContent, type ContentRenderer } from './renderContent';
import type { Step } from './step';

/** Typed content and pictures are stored this finely, sharp on any printer. */
const DOTS_PER_INCH = 250;
/** A world unit of a PDF's pages is a CSS pixel. */
const POINTS_PER_UNIT = 72 / 96;

export interface BuiltPdf {
  bytes: Uint8Array;
  /** How many pictures could not be loaded and are missing. */
  missing: number;
  /** Notes beside the pages of an annotated PDF got pages of their own. */
  hasExtraPages: boolean;
}

interface Build {
  pdf: PDFDocument;
  missing: number;
}

export async function buildPdf(
  scene: SceneData,
  assets: AssetStore,
  step: Step,
): Promise<BuiltPdf> {
  const elements = sceneElements(scene);
  const original = elements.find((element) => element.type === 'pdf-page');
  const pdf = original ? await openOriginal(original, assets) : await PDFDocument.create();
  const renderer = await createContentRenderer();
  const build: Build = { pdf, missing: 0 };
  try {
    let hasExtraPages = false;
    if (original) hasExtraPages = await annotate(build, original, assets, elements, renderer, step);
    else await addDraftPages(build, requireLayout(elements), assets, elements, renderer, step);
    // Form fields keep the look that the file gave them.
    const bytes = await pdf.save({ updateFieldAppearances: false });
    return { bytes, missing: build.missing, hasExtraPages };
  } finally {
    renderer.dispose();
  }
}

function requireLayout(elements: readonly CanvasElement[]): DraftLayout {
  const layout = layoutDraft(elements);
  if (!layout) throw new ExportError('There is nothing on this page to export yet.');
  return layout;
}

async function addDraftPages(
  build: Build,
  layout: DraftLayout,
  assets: AssetStore,
  elements: readonly CanvasElement[],
  renderer: ContentRenderer,
  step: Step,
): Promise<void> {
  const paint = createPagePainter(imageSource(build, assets, renderer, layout.scale));
  for (const [index, page] of layout.pages.entries()) {
    await step(index, layout.pages.length);
    const scale = pageScale(layout, page);
    const origin = { x: layout.left, y: page.top };
    const onPage = new Set(page.ids);
    await paint(build.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]), {
      matrix: worldToPage(origin, scale, MARGIN, PAGE_HEIGHT - MARGIN),
      elements: elements.filter(({ id }) => onPage.has(id)),
      cut: {
        ids: page.cutIds,
        window: { ...origin, width: (PAGE_WIDTH - 2 * MARGIN) / scale, height: page.height },
      },
    });
  }
}

/** Returns whether pages were added for what is beside the original ones. */
async function annotate(
  build: Build,
  original: PdfPageElement,
  assets: AssetStore,
  elements: readonly CanvasElement[],
  renderer: ContentRenderer,
  step: Step,
): Promise<boolean> {
  const { pages, beside } = assignToPages(elements);
  const transforms = await readPageTransforms(await readOriginal(original, assets));
  const paint = createPagePainter(imageSource(build, assets, renderer, POINTS_PER_UNIT));
  const extra = layoutDraft(beside);
  const total = pages.length + (extra?.pages.length ?? 0);
  const targets = build.pdf.getPages();

  for (const [index, { page, notes }] of pages.entries()) {
    await step(index, total);
    const target = targets[page.pageNumber - 1];
    const transform = transforms[page.pageNumber - 1];
    if (notes.length === 0) continue;
    // A damaged file can have fewer pages here than on screen, and no note may get lost quietly.
    if (!target || !transform) throw new ExportError(new PdfImportError('corrupt').message);
    // The transform of the viewer goes from the PDF to the page as it is shown, cropped and rotated.
    const matrix = shiftOrigin(invertMatrix(transform), page);
    await paint(target, { matrix, elements: notes });
  }
  if (!extra) return false;
  await addDraftPages(build, extra, assets, beside, renderer, (done) =>
    step(pages.length + done, total),
  );
  return true;
}

/** Pictures and typed content as images in the PDF, each stored once however often it is drawn. */
function imageSource(
  build: Build,
  assets: AssetStore,
  renderer: ContentRenderer,
  pointsPerUnit: number,
): ImageSource {
  const pixelsPerUnit = (pointsPerUnit * DOTS_PER_INCH) / 72;
  const known = new Map<string, ReturnType<ImageSource>>();

  const embed = async (element: CanvasElement): ReturnType<ImageSource> => {
    if (element.type === 'image') {
      const picture = await loadPicture(assets, element.assetId);
      if (!picture) {
        build.missing += 1;
        return null;
      }
      const { bitmap, isPhoto } = picture;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(Math.min(bitmap.width, element.width * pixelsPerUnit));
      canvas.height = Math.ceil((canvas.width * bitmap.height) / bitmap.width);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const file = await canvasToBlob(canvas, isPhoto ? 'image/jpeg' : 'image/png');
      const bytes = await file.arrayBuffer();
      const image = await (isPhoto ? build.pdf.embedJpg(bytes) : build.pdf.embedPng(bytes));
      return { image: await compressed(image), area: element };
    }
    if (!hasContent(element)) return null;
    const { image: canvas, area } = await renderer.render(element, pixelsPerUnit);
    const image = await build.pdf.embedPng(await (await canvasToBlob(canvas)).arrayBuffer());
    return {
      image: await compressed(image),
      area: { ...area, x: element.x + area.x, y: element.y + area.y },
    };
  };

  return (element) => {
    let picture = known.get(element.id);
    if (!picture) {
      picture = embed(element);
      known.set(element.id, picture);
    }
    return picture;
  };
}

/** Compressed now, one at a time, instead of all of them at once when the file is written. */
async function compressed(image: PDFImage): Promise<PDFImage> {
  await image.embed();
  await nextTask();
  return image;
}

async function readOriginal(page: PdfPageElement, assets: AssetStore): Promise<Blob> {
  try {
    return await assets.get(page.assetId);
  } catch (cause) {
    throw new ExportError(
      'The PDF file could not be loaded. Check your connection and try again.',
      {
        cause,
      },
    );
  }
}

async function openOriginal(page: PdfPageElement, assets: AssetStore): Promise<PDFDocument> {
  const file = await readOriginal(page, assets);
  try {
    const pdf = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
    // Fails now rather than halfway through for a file whose pages cannot be found.
    pdf.getPages();
    return pdf;
  } catch (cause) {
    throw new ExportError(
      cause instanceof EncryptedPDFError
        ? 'This PDF is protected against changes, so notes cannot be added to a copy of it.'
        : new PdfImportError('corrupt').message,
      { cause },
    );
  }
}
