/** Decides which part of the canvas the AI gets to see. */
import {
  inflateRect,
  intersection,
  rectCenter,
  rectsIntersect,
  rectUnion,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { CanvasContext } from '../protocol';

export interface CanvasViewChoice {
  focus: CanvasContext['focus'];
  /** The world rect to photograph. */
  region: Rect;
}

/** Surroundings shown around a selection: the lines above usually define its symbols. */
const SELECTION_MARGIN = 180;
/** Paper shown around the content of the viewport, so the AI can see which sides are free. */
const CONTENT_MARGIN = 120;
/** Handwriting becomes unreadable when more than this is squeezed into one snapshot. */
const MAX_SIDE = 3000;

export function chooseView(
  scene: SceneData,
  selection: readonly ElementId[],
  viewport: Rect,
): CanvasViewChoice {
  const selected = rectUnion(selection.flatMap((id) => scene.elements[id] ?? []));
  if (selected) return { focus: 'selection', region: inflateRect(selected, SELECTION_MARGIN) };

  const elements = Object.values(scene.elements);
  const visible = rectUnion(elements.filter((element) => rectsIntersect(element, viewport)));
  if (visible) {
    // Cutting away empty paper gives the handwriting more pixels, above all when zoomed out.
    const region = intersection(viewport, inflateRect(visible, CONTENT_MARGIN)) ?? viewport;
    return { focus: 'viewport', region };
  }

  const content = rectUnion(elements);
  if (!content) return { focus: 'viewport', region: viewport };
  // The user looks at empty paper but means the work somewhere else on it.
  return { focus: 'viewport', region: nearestPart(inflateRect(content, CONTENT_MARGIN), viewport) };
}

/** The part of a large area that is closest to what is on screen. */
function nearestPart(area: Rect, viewport: Rect): Rect {
  const width = Math.min(area.width, MAX_SIDE);
  const height = Math.min(area.height, MAX_SIDE);
  const center = rectCenter(viewport);
  return {
    x: clamp(center.x - width / 2, area.x, area.x + area.width - width),
    y: clamp(center.y - height / 2, area.y, area.y + area.height - height),
    width,
    height,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
