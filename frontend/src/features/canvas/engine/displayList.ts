/**
 * Decides what a canvas view shows at this moment: the scene plus pending AI proposals, with
 * fades and drag offsets applied, limited to what is on screen. Pure, so the painters can stay
 * simple and the rules can be tested.
 */
import { assertNever } from '@/shared/lib/assert';
import { annotationLines } from '../model/annotation';
import { visibleWorldRect } from '../model/camera';
import { sceneElements } from '../model/elements';
import {
  inflateRect,
  rectCenter,
  rectContainsPoint,
  rectsIntersect,
  rectUnion,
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
    case 'annotation': {
      const { x, y } = element;
      const points = annotationLines(element).flat();
      const corners = points.map((p) => ({ x: x + p.x, y: y + p.y, width: 0, height: 0 }));
      return inflateRect(rectUnion([element, ...corners]) ?? element, MARK_MARGIN);
    }
    case 'text':
    case 'block':
    case 'image':
    case 'pdf-page':
      return element;
    default:
      return assertNever(element);
  }
}

export function pdfPages(scene: SceneData): CanvasElement[] {
  return sceneElements(scene).filter((element) => element.type === 'pdf-page');
}

export function isOnPage(pages: readonly Rect[], point: Point): boolean {
  return pages.some((page) => rectContainsPoint(page, point));
}
