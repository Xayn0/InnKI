/**
 * Pure camera math: converting between world and screen space, panning, zooming and framing.
 * Screen points are CSS pixels relative to the canvas's top-left corner.
 */
import { rectBottom, rectContainsRect, rectRight } from './geometry';
import type { Camera, Point, Rect, Size } from './types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** Screen space kept free around framed content, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Room for the floating toolbar at the top and a comfortable margin elsewhere. */
export const FRAME_INSETS: Insets = { top: 76, right: 32, bottom: 32, left: 32 };

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToWorld(camera: Camera, point: Point): Point {
  return { x: point.x / camera.zoom + camera.x, y: point.y / camera.zoom + camera.y };
}

export function worldToScreen(camera: Camera, point: Point): Point {
  return { x: (point.x - camera.x) * camera.zoom, y: (point.y - camera.y) * camera.zoom };
}

export function worldRectToScreen(camera: Camera, rect: Rect): Rect {
  const { x, y } = worldToScreen(camera, rect);
  return { x, y, width: rect.width * camera.zoom, height: rect.height * camera.zoom };
}

/** The part of the world visible in a viewport of the given size. */
export function visibleWorldRect(camera: Camera, viewport: Size): Rect {
  return {
    x: camera.x,
    y: camera.y,
    width: viewport.width / camera.zoom,
    height: viewport.height / camera.zoom,
  };
}

/** The part of the visible world that is comfortable to read: clear of the toolbar and the edges. */
export function readableWorldRect(camera: Camera, viewport: Size): Rect {
  const free = freeArea(viewport, FRAME_INSETS);
  return {
    ...screenToWorld(camera, free),
    width: free.width / camera.zoom,
    height: free.height / camera.zoom,
  };
}

/** Moves the content by a screen-space delta, so it follows the finger exactly. */
export function panCamera(camera: Camera, delta: Point): Camera {
  return {
    x: camera.x - delta.x / camera.zoom,
    y: camera.y - delta.y / camera.zoom,
    zoom: camera.zoom,
  };
}

/** Sets the zoom (clamped) while keeping the world point under `screenPoint` in place. */
export function zoomCameraAt(camera: Camera, screenPoint: Point, zoom: number): Camera {
  const nextZoom = clampZoom(zoom);
  const fixed = screenToWorld(camera, screenPoint);
  return {
    x: fixed.x - screenPoint.x / nextZoom,
    y: fixed.y - screenPoint.y / nextZoom,
    zoom: nextZoom,
  };
}

/** Centers `rect` in the viewport, zoomed so it fits, but never closer than `maxZoom`. */
export function fitRect(
  rect: Rect,
  viewport: Size,
  { insets = FRAME_INSETS, maxZoom = 1 }: { insets?: Insets; maxZoom?: number } = {},
): Camera {
  const free = freeArea(viewport, insets);
  const zoom = clampZoom(
    Math.min(maxZoom, free.width / Math.max(rect.width, 1), free.height / Math.max(rect.height, 1)),
  );
  return {
    x: rect.x + rect.width / 2 - (free.x + free.width / 2) / zoom,
    y: rect.y + rect.height / 2 - (free.y + free.height / 2) / zoom,
    zoom,
  };
}

/**
 * The smallest camera change that makes `rect` fully visible. Returns the same camera when it
 * already is, pans when it fits at the current zoom, and zooms out only when it does not.
 */
export function revealCamera(
  camera: Camera,
  rect: Rect,
  viewport: Size,
  insets: Insets = FRAME_INSETS,
): Camera {
  const free = freeArea(viewport, insets);
  if (rectContainsRect(free, worldRectToScreen(camera, rect))) return camera;

  const { zoom } = fitRect(rect, viewport, { insets, maxZoom: camera.zoom });
  // About the top left corner of the free area, where the writing usually starts.
  const zoomed = zoom < camera.zoom ? zoomCameraAt(camera, free, zoom) : camera;
  const onScreen = worldRectToScreen(zoomed, rect);
  return panCamera(zoomed, {
    x: Math.max(0, free.x - onScreen.x) - Math.max(0, rectRight(onScreen) - rectRight(free)),
    y: Math.max(0, free.y - onScreen.y) - Math.max(0, rectBottom(onScreen) - rectBottom(free)),
  });
}

function freeArea(viewport: Size, insets: Insets): Rect {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, viewport.width - insets.left - insets.right),
    height: Math.max(1, viewport.height - insets.top - insets.bottom),
  };
}
