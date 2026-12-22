import { FRAME_INSETS, fitRect } from './camera';
import { rectUnion } from './geometry';
import { sceneElements } from './elements';
import type { Camera, SceneData, Size } from './types';

export const ORIGIN_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

/**
 * Where to look when a document has no saved camera: the top of the first page of a PDF, fitted
 * to the width for reading, or all content of a draft.
 */
export function homeCamera(scene: SceneData, viewport: Size): Camera {
  const elements = sceneElements(scene);
  const firstPage = elements.find((element) => element.type === 'pdf-page');
  if (firstPage) {
    const { top, right, bottom, left } = FRAME_INSETS;
    const aspect = (viewport.height - top - bottom) / Math.max(1, viewport.width - left - right);
    const topOfPage = {
      ...firstPage,
      height: Math.min(firstPage.height, firstPage.width * aspect),
    };
    return fitRect(topOfPage, viewport, { maxZoom: 1.25 });
  }
  const bounds = rectUnion(elements);
  return bounds ? fitRect(bounds, viewport) : ORIGIN_CAMERA;
}
