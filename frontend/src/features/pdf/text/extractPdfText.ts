/** Text of the PDF pages in view, for the AI context. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { rectFromPoints, rectsIntersect } from '@/features/canvas/model/geometry';
import type { PdfPageElement, Rect, SceneData } from '@/features/canvas/model/types';
import { getPdfDocuments } from '../document/sharedDocuments';
import { layoutText, type TextFragment } from './layoutText';

type TextItem = Extract<
  Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'][number],
  { str: string }
>;

/** Keeps the AI prompt affordable: about ten dense pages. */
const MAX_CHARACTERS = 20_000;

/**
 * The full text of every page that intersects `worldRect`, top page first, each under a
 * "[Page n]" heading and cut off at 20,000 characters. Pages without text (scans) or that cannot be
 * read are left out: the AI still sees them in the canvas image.
 */
export async function extractPdfText(scene: SceneData, worldRect: Rect): Promise<string> {
  let text = '';
  for (const element of pagesInView(scene, worldRect)) {
    const pageText = await readPageText(element);
    if (pageText) text += `${text && '\n\n'}[Page ${element.pageNumber}]\n${pageText}`;
    if (text.length >= MAX_CHARACTERS) break;
  }
  // The second step removes half of a surrogate pair, which is not valid in JSON requests.
  return text.slice(0, MAX_CHARACTERS).replace(/[\uD800-\uDBFF]$/, '');
}

function pagesInView(scene: SceneData, worldRect: Rect): PdfPageElement[] {
  return Object.values(scene.elements)
    .filter((element) => element.type === 'pdf-page')
    .filter((page) => rectsIntersect(page, worldRect))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

async function readPageText({ assetId, pageNumber }: PdfPageElement): Promise<string> {
  try {
    return await getPdfDocuments().withPage(assetId, pageNumber, async (page) => {
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const fragments = items
        .filter((item): item is TextItem => 'str' in item && item.str !== '')
        .map((item): TextFragment => ({ text: item.str, bounds: itemBounds(item, viewport) }));
      return layoutText(fragments);
    });
  } catch (error) {
    console.warn(`Could not read the text of PDF page ${pageNumber}`, error);
    return '';
  }
}

/**
 * Where a text item appears on the page as displayed. `transform` maps the glyph space of the item
 * to PDF space: its columns are the writing direction, the upward direction (one font size long)
 * and the baseline start. Going through the viewport applies the page rotation.
 */
function itemBounds(
  item: TextItem,
  viewport: { convertToViewportPoint(x: number, y: number): number[] },
): Rect {
  const [alongX = 0, alongY = 0, upX = 0, upY = 0, x = 0, y = 0] = item.transform as number[];
  const length = item.width / (Math.hypot(alongX, alongY) || 1);
  const [startX = 0, startY = 0] = viewport.convertToViewportPoint(x, y);
  const [endX = 0, endY = 0] = viewport.convertToViewportPoint(
    x + alongX * length + upX,
    y + alongY * length + upY,
  );
  return rectFromPoints({ x: startX, y: startY }, { x: endX, y: endY });
}
