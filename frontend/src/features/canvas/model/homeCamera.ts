import { FRAME_INSETS, fitRect, visibleWorldRect } from './camera';
import { rectCenter, rectDistance, rectUnion } from './geometry';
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
  const [firstPage] = findPages(scene);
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
 * The way back for someone who sees nothing but empty paper. In a PDF, it is the page close to where
 * they are, because the first one may be far away from what they were reading.
 */
export function returnCamera(camera: Camera, scene: SceneData, viewport: Size): Camera {
  const { x, y } = rectCenter(visibleWorldRect(camera, viewport));
  const distanceTo = (page: PdfPageElement) => rectDistance(page, { x, y, width: 0, height: 0 });
  const [nearestPage] = findPages(scene).toSorted((a, b) => distanceTo(a) - distanceTo(b));
  if (!nearestPage) return homeCamera(scene, viewport);
  return columnCamera(nearestPage, viewport, nearestPage.y, pageZoom(nearestPage, viewport));
}

/**
 * Where to look after the canvas changed its size. A PDF that fills the width keeps filling it, so
 * that opening the assistant or a second editor does not cut off its pages. The line at the top
 * stays where it is. Everything else stays at the zoom the user chose.
 */
export function resizeCamera(camera: Camera, scene: SceneData, before: Size, after: Size): Camera {
  const [page] = findPages(scene);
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

function findPages(scene: SceneData): PdfPageElement[] {
  return sceneElements(scene).filter((element) => element.type === 'pdf-page');
}
