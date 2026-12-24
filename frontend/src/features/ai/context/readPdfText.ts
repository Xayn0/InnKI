/** The text of the PDF pages that a question is about, those in view first. */
import { rectsIntersect, type CanvasElement, type Rect, type SceneData } from '@/features/canvas';
import { extractPdfText } from '@/features/pdf';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS, type CanvasContext } from '../protocol';

/**
 * With the scope `document`, the text of all other pages follows, up to the limit. It tells the AI
 * what is on the pages that there are no pictures of. Undefined when there is no text.
 */
export async function readPdfText(
  scene: SceneData,
  visible: Rect | null,
  scope: CanvasContext['scope'],
  max: number = LIMITS.pdfText,
): Promise<string | undefined> {
  const isVisible = (page: CanvasElement) => visible !== null && rectsIntersect(page, visible);
  const pages = Object.values(scene.elements)
    .filter((element) => element.type === 'pdf-page')
    .filter((page) => scope === 'document' || isVisible(page))
    .toSorted((a, b) => Number(isVisible(b)) - Number(isVisible(a)) || a.y - b.y);

  let text = '';
  for (const page of pages) {
    const pageText = await extractPdfText({ ...scene, elements: { [page.id]: page } }, page);
    if (pageText) text += `${text && '\n\n'}${pageText}`;
    if (text.length >= max) break;
  }
  return truncate(text, max) || undefined;
}
