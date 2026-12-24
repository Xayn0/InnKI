/**
 * Decides what a canvas view shows at this moment: the scene plus pending AI proposals, with
 * fades and drag offsets applied, limited to what is on screen. Pure, so the painters can stay
 * simple and the rules can be tested.
 */
import { assertNever } from '@/shared/lib/assert';
import { markBounds } from '../model/annotation';
import { visibleWorldRect } from '../model/camera';
import { sceneElements } from '../model/elements';
import {
  inflateRect,
  rectCenter,
  rectContainsPoint,
  rectsIntersect,
  translateRect,
} from '../model/geometry';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from '../model/types';
import type { SceneState } from '../state/sceneStore';
import type { ViewState } from '../state/viewStore';

export interface DisplayItem<T extends CanvasElement = CanvasElement> {
  element: T;
  /** 1 for normal content, less for ghosts and for elements that are about to disappear. */
  opacity: number;
  /** World position to draw at; differs from the element's own while it is dragged. */
  at: Point;
  /** World area the element covers when painted, which can be more than its own box. */
  bounds: Rect;
  /** On a PDF page, which is white in every theme, so ink must be dark there. */
  onPage: boolean;
  selected: boolean;
}

export const GHOST_OPACITY = 0.6;
export const FADED_OPACITY = 0.25;
/** Room for the selection halo and for the line width of AI marks. */
const MARK_MARGIN = 6;

export function buildDisplayList(
  { scene, selection, preview }: Pick<SceneState, 'scene' | 'selection' | 'preview'>,
  { camera, viewport, interaction }: Pick<ViewState, 'camera' | 'viewport' | 'interaction'>,
): DisplayItem[] {
  const visible = visibleWorldRect(camera, viewport);
  const faded = new Set<ElementId>(preview.flatMap((item) => item.replacesIds));
  if (interaction.kind === 'erasing') interaction.ids.forEach((id) => faded.add(id));
  const selected = new Set(selection);
  const drag = interaction.kind === 'moving' ? interaction.offset : { x: 0, y: 0 };
  const pages = pdfPages(scene);

  const show = (element: CanvasElement, opacity: number): DisplayItem[] => {
    const isSelected = selected.has(element.id);
    const offset = isSelected ? drag : { x: 0, y: 0 };
    const bounds = translateRect(paintedBounds(element), offset);
    if (!rectsIntersect(bounds, visible)) return [];
    const box = translateRect(element, offset);
    const onPage = isOnPage(pages, rectCenter(box));
    const at = { x: box.x, y: box.y };
    return [{ element, opacity, at, bounds, onPage, selected: isSelected }];
  };

  return [
    ...sceneElements(scene).flatMap((el) => show(el, faded.has(el.id) ? FADED_OPACITY : 1)),
    ...preview.flatMap((item) => item.elements).flatMap((el) => show(el, GHOST_OPACITY)),
  ];
}

function paintedBounds(element: CanvasElement): Rect {
  switch (element.type) {
    case 'stroke':
      // Full pressure makes the line wider than its nominal size.
      return inflateRect(element, element.size / 2 + MARK_MARGIN);
    case 'annotation':
      return inflateRect(markBounds(element), MARK_MARGIN * Math.max(1, element.scale ?? 1));
    case 'text':
    case 'block':
    case 'image':
    case 'pdf-page':
      return element;
    default:
      return assertNever(element);
  }
}

const pagesByScene = new WeakMap<SceneData, CanvasElement[]>();

/** Asked for on every frame of a stroke, so the answer is kept for as long as the scene is. */
export function pdfPages(scene: SceneData): CanvasElement[] {
  let pages = pagesByScene.get(scene);
  if (!pages) {
    pages = sceneElements(scene).filter((element) => element.type === 'pdf-page');
    pagesByScene.set(scene, pages);
  }
  return pages;
}

export function isOnPage(pages: readonly Rect[], point: Point): boolean {
  return pages.some((page) => rectContainsPoint(page, point));
}
