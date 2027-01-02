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
import { scaledRect } from '../model/scale';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from '../model/types';
import type { SceneState } from '../state/sceneStore';
import type { ViewState } from '../state/viewStore';

export interface DisplayItem<T extends CanvasElement = CanvasElement> {
  element: T;

  opacity: number;

  at: Point;

  bounds: Rect;

  scale?: number;

  onPage: boolean;
  selected: boolean;
}

export const GHOST_OPACITY = 0.6;
export const FADED_OPACITY = 0.25;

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
    if (interaction.kind === 'resizing' && isSelected) {
      const { anchor, scale } = interaction;
      const at = {
        x: anchor.x + (element.x - anchor.x) * scale,
        y: anchor.y + (element.y - anchor.y) * scale,
      };
      const box = {
        x: at.x,
        y: at.y,
        width: element.width * scale,
        height: element.height * scale,
      };
      const bounds =
        element.type === 'stroke'
          ? inflateRect(box, (element.size * scale) / 2 + MARK_MARGIN)
          : scaledRect(paintedBounds(element), anchor, scale);
      if (!rectsIntersect(bounds, visible)) return [];
      const onPage = isOnPage(pages, rectCenter(box));
      return [{ element, opacity, at, bounds, scale, onPage, selected: true }];
    }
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
