/**
 * A page of OneNote as a draft. Everything keeps its place relative to the rest, and all of it moves to
 * the corner of the paper, because in OneNote people can also write to the left of a page and above it.
 */
import { createEmptyScene, readScene, type CanvasElement, type SceneData } from '@/features/canvas';
import { ONENOTE_LIMITS } from './limits';
import { mapOutline, type MeasureMarkdown } from './mapOutline';
import { mapPicture, type StoredPictures } from './mapPicture';
import { mapStroke } from './mapStroke';
import { moveTo } from './moveTo';
import type { ParsedImage, ParsedPage } from './parsedSection';
import { HALF_INCH } from './units';

/** Free paper around the content, as in the example draft. */
const PAGE_MARGIN = 48;

/** What lies on top of what, from back to front. */
const LAYERS: Array<(element: CanvasElement) => boolean> = [
  ({ type }) => type === 'image',
  ({ type }) => type === 'text' || type === 'block',
  (element) => element.type === 'stroke' && element.tool === 'highlighter',
  (element) => element.type === 'stroke' && element.tool === 'pen',
];

export interface MappedPage {
  scene: SceneData;
  /** Whether there was too much on the page for one draft. */
  isTruncated: boolean;
}

export async function mapPage(
  page: ParsedPage,
  pictures: StoredPictures,
  measure: MeasureMarkdown,
): Promise<MappedPage> {
  const elements: CanvasElement[] = [
    ...backgroundFirst(page.images).flatMap((image) => {
      const at = { x: image.offset_x * HALF_INCH, y: image.offset_y * HALF_INCH };
      return mapPicture(image, pictures, at) ?? [];
    }),
    ...page.strokes.map(mapStroke),
  ];
  for (const outline of page.outlines) {
    elements.push(...(await mapOutline(outline, pictures, measure)));
  }

  const layered = LAYERS.flatMap((belongs) => elements.filter(belongs));
  const kept = layered.slice(0, ONENOTE_LIMITS.maxElementsPerPage);
  const placed = moveTo(kept, { x: PAGE_MARGIN, y: PAGE_MARGIN });
  return {
    scene: readScene({
      ...createEmptyScene(),
      elements: Object.fromEntries(placed.map((element) => [element.id, element])),
      order: placed.map(({ id }) => id),
    }),
    isTruncated: kept.length < layered.length,
  };
}

function backgroundFirst(images: readonly ParsedImage[]): ParsedImage[] {
  return images.toSorted((a, b) => Number(b.is_background) - Number(a.is_background));
}
