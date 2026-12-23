import {
  rectsIntersect,
  renderSnapshot,
  sceneElements,
  type PdfPageElement,
  type SceneData,
} from '@/features/canvas';

/** About 150 dots per inch, enough to read a page next to one's own notes. */
const LONGEST_SIDE_PX = 1600;

/**
 * Pictures of the PDF pages that something is written on, as data addresses by element id. A browser
 * cannot show PDF pages behind ink. Pages without notes can be read in the original.
 */
export async function renderAnnotatedPages(
  scene: SceneData,
  hasFile: (assetId: string) => boolean,
): Promise<Map<string, string>> {
  const elements = sceneElements(scene);
  const notes = elements.filter(({ type }) => type !== 'pdf-page');
  const pages = elements.filter(
    (element): element is PdfPageElement =>
      element.type === 'pdf-page' &&
      hasFile(element.assetId) &&
      notes.some((note) => rectsIntersect(note, element)),
  );

  const images = new Map<string, string>();
  // One after the other, because each of them takes a lot of memory for a moment.
  for (const page of pages) {
    const onlyPage = { ...scene, elements: { [page.id]: page }, order: [page.id] };
    const { mediaType, imageBase64 } = await renderSnapshot(
      { scene: onlyPage, preview: [] },
      page,
      { maxSidePx: LONGEST_SIDE_PX },
    );
    images.set(page.id, `data:${mediaType};base64,${imageBase64}`);
  }
  return images;
}
