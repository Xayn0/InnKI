import { createEmptyScene, readScene, type CanvasElement, type SceneData } from '@/features/canvas';
import { ONENOTE_LIMITS, HALF_INCH } from './oneNoteHelpers';
import { mapOutline, moveTo, type MeasureMarkdown } from './mapOutline';
import { mapPicture, type StoredPictures } from './mapPicture';
import { mapStroke } from './mapStroke';
import type { ParsedImage, ParsedPage } from './parsedSection';

const PAGE_MARGIN = 48;

const LAYERS: Array<(element: CanvasElement) => boolean> = [
  ({ type }) => type === 'image',
  ({ type }) => type === 'text' || type === 'block',
  (element) => element.type === 'stroke' && element.tool === 'highlighter',
  (element) => element.type === 'stroke' && element.tool === 'pen',
];

export interface MappedPage {
  scene: SceneData;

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
