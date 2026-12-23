import { FRAME_INSETS, fitRect } from './camera';
import { rectUnion } from './geometry';
import { sceneElements } from './elements';
import type { Camera, PdfPageElement, SceneData, Size } from './types';

export const ORIGIN_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

/** Pages do not grow beyond this on wide screens. */
const MAX_PAGE_ZOOM = 1.25;

/**
 * Where to look when a document has no saved camera: the top of the first page of a PDF, fitted
 * to the width for reading, or all content of a draft.
 */
export function homeCamera(scene: SceneData, viewport: Size): Camera {
  const firstPage = findFirstPage(scene);
  if (firstPage) return pageCamera(firstPage, viewport, firstPage.y);
  const bounds = rectUnion(sceneElements(scene));
  return bounds ? fitRect(bounds, viewport) : ORIGIN_CAMERA;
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

  return pageCamera(page, after, camera.y + FRAME_INSETS.top / camera.zoom);
}

/** Fits a page to the width, with the world line `y` right below the toolbar. */
function pageCamera(page: PdfPageElement, viewport: Size, y: number): Camera {
  const zoom = pageZoom(page, viewport);
  return {
    x: page.x + page.width / 2 - viewport.width / 2 / zoom,
    y: y - FRAME_INSETS.top / zoom,
    zoom,
  };
}

/** The zoom at which a page fills the width. */
function pageZoom(page: PdfPageElement, viewport: Size): number {
  const { left, right } = FRAME_INSETS;
  return Math.min(MAX_PAGE_ZOOM, Math.max(1, viewport.width - left - right) / page.width);
}

function findFirstPage(scene: SceneData): PdfPageElement | undefined {
  return sceneElements(scene).find((element) => element.type === 'pdf-page');
}
