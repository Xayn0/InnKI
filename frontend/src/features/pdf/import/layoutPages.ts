/** Lays the pages of a PDF out as canvas elements. Pure. */
import { nanoid } from 'nanoid';
import {
  createEmptyScene,
  type PdfPageElement,
  type SceneData,
  type Size,
} from '@/features/canvas/model/types';

const PAGE_GAP = 32;

/** One locked element per page, stacked from the world origin and centered in a column. */
export function layoutPages(assetId: string, pageSizes: readonly Size[]): SceneData {
  const columnWidth = Math.max(...pageSizes.map((size) => size.width));
  const createdAt = Date.now();
  let y = 0;
  const pages = pageSizes.map((size, index): PdfPageElement => {
    const page: PdfPageElement = {
      id: nanoid(),
      type: 'pdf-page',
      author: 'user',
      createdAt,
      locked: true,
      x: (columnWidth - size.width) / 2,
      y,
      ...size,
      assetId,
      pageNumber: index + 1,
    };
    y += size.height + PAGE_GAP;
    return page;
  });
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(pages.map((page) => [page.id, page])),
    order: pages.map((page) => page.id),
  };
}
