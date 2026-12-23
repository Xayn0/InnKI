import { FRAME_INSETS, fitRect } from './camera';
import { rectUnion } from './geometry';
import { sceneElements } from './elements';
import type { Camera, PdfPageElement, Rect, SceneData, Size } from './types';

export const ORIGIN_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

/** Pages do not grow beyond this on wide screens. */
const MAX_PAGE_ZOOM = 1.25;
/** Zoomed out farther than this, text is hard to read. */
const MIN_READABLE_ZOOM = 0.8;

/**
 * Where to look when a document has no saved camera: the top of the first page of a PDF, fitted
 * to the width for reading, or all content of a draft. A draft that is one long column, such as a
 * summary, starts at its top like a page.
 */
export function homeCamera(scene: SceneData, viewport: Size): Camera {
  const firstPage = findFirstPage(scene);
  if (firstPage) {
    return columnCamera(firstPage, viewport, firstPage.y, pageZoom(firstPage, viewport));
  }
  const bounds = rectUnion(sceneElements(scene));
  if (!bounds) return ORIGIN_CAMERA;

  const overview = fitRect(bounds, viewport);
  const columnZoom = Math.min(1, widthZoom(bounds, viewport));
  const isLongColumn = overview.zoom < MIN_READABLE_ZOOM && columnZoom >= MIN_READABLE_ZOOM;
  return isLongColumn ? columnCamera(bounds, viewport, bounds.y, columnZoom) : overview;
}

/**
 * Where to look after the canvas changed its size. A PDF that fills the width keeps filling it, so
 * that opening the assistant or a second editor does not cut off its pages. The line at the top
 * stays where it is. Everything else stays at the zoom the user chose.
 */
export function resizeCamera(camera: Camera, scene: SceneData, before: Size, after: Size): Camera {
  const page = findFirstPage(scene);
  if (!page || before.width === after.width) return camera;
  if (Math.abs(camera.zoom / pageZoom(page, before) - 1) > 0.01) return camera;

  const topLine = camera.y + FRAME_INSETS.top / camera.zoom;
  return columnCamera(page, after, topLine, pageZoom(page, after));
}

/** Centers a column on the screen, with the world line `y` right below the toolbar. */
function columnCamera(column: Rect, viewport: Size, y: number, zoom: number): Camera {
  return {
    x: column.x + column.width / 2 - viewport.width / 2 / zoom,
    y: y - FRAME_INSETS.top / zoom,
    zoom,
  };
}

/** The zoom at which a page fills the width. */
function pageZoom(page: PdfPageElement, viewport: Size): number {
  return Math.min(MAX_PAGE_ZOOM, widthZoom(page, viewport));
}

/** The zoom at which something fills the width of the screen, apart from its margins. */
function widthZoom({ width }: Size, viewport: Size): number {
  const { left, right } = FRAME_INSETS;
  return Math.max(1, viewport.width - left - right) / Math.max(1, width);
}

function findFirstPage(scene: SceneData): PdfPageElement | undefined {
  return sceneElements(scene).find((element) => element.type === 'pdf-page');
}
