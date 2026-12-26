import { FRAME_INSETS, fitRect, visibleWorldRect } from './camera';
import { rectCenter, rectContainsRect, rectDistance } from './geometry';
import { sceneElements } from './elements';
import { cornerCamera, keepOnPaper, sceneBounds } from './paper';
import type { Camera, PdfPageElement, Point, Rect, SceneData, Size } from './types';

export const ORIGIN_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

const MAX_PAGE_ZOOM = 1.25;

const MIN_READABLE_ZOOM = 0.8;

export function homeCamera(scene: SceneData, viewport: Size, corner: Point | null): Camera {
  const [firstPage] = findPages(scene);
  if (firstPage) {
    return columnCamera(firstPage, viewport, firstPage.y, pageZoom(firstPage, viewport));
  }
  const overview = overviewCamera(scene, viewport, corner);
  const content = sceneBounds(scene);
  if (!content) return overview;

  const columnZoom = Math.min(1, widthZoom(content, viewport));
  const isLongColumn = overview.zoom < MIN_READABLE_ZOOM && columnZoom >= MIN_READABLE_ZOOM;
  if (!isLongColumn) return overview;
  const top = columnCamera(content, viewport, content.y, columnZoom);
  return keepOnPaper(top, { corner, content }, viewport);
}

export function overviewCamera(scene: SceneData, viewport: Size, corner: Point | null): Camera {
  const content = sceneBounds(scene);
  if (!content) return corner ? cornerCamera(corner) : ORIGIN_CAMERA;
  const centered = fitRect(content, viewport);
  if (!corner) return centered;
  const fromCorner = cornerCamera(corner, centered.zoom);
  return rectContainsRect(visibleWorldRect(fromCorner, viewport), content)
    ? fromCorner
    : keepOnPaper(centered, { corner, content }, viewport);
}

export function returnCamera(
  camera: Camera,
  scene: SceneData,
  viewport: Size,
  corner: Point | null,
): Camera {
  const { x, y } = rectCenter(visibleWorldRect(camera, viewport));
  const distanceTo = (page: PdfPageElement) => rectDistance(page, { x, y, width: 0, height: 0 });
  const [nearestPage] = findPages(scene).toSorted((a, b) => distanceTo(a) - distanceTo(b));
  if (!nearestPage) return homeCamera(scene, viewport, corner);
  return columnCamera(nearestPage, viewport, nearestPage.y, pageZoom(nearestPage, viewport));
}

export function resizeCamera(camera: Camera, scene: SceneData, before: Size, after: Size): Camera {
  const [page] = findPages(scene);
  if (!page || before.width === after.width) return camera;
  if (Math.abs(camera.zoom / pageZoom(page, before) - 1) > 0.01) return camera;

  const topLine = camera.y + FRAME_INSETS.top / camera.zoom;
  return columnCamera(page, after, topLine, pageZoom(page, after));
}

function columnCamera(column: Rect, viewport: Size, y: number, zoom: number): Camera {
  return {
    x: column.x + column.width / 2 - viewport.width / 2 / zoom,
    y: y - FRAME_INSETS.top / zoom,
    zoom,
  };
}

function pageZoom(page: PdfPageElement, viewport: Size): number {
  return Math.min(MAX_PAGE_ZOOM, widthZoom(page, viewport));
}

function widthZoom({ width }: Size, viewport: Size): number {
  const { left, right } = FRAME_INSETS;
  return Math.max(1, viewport.width - left - right) / Math.max(1, width);
}

function findPages(scene: SceneData): PdfPageElement[] {
  return sceneElements(scene).filter((element) => element.type === 'pdf-page');
}
