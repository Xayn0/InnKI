import { annotationLines, annotationLineWidth, highlightFill } from '../model/annotation';
import type { AnnotationElement, CanvasElement, StrokeElement } from '../model/types';
import type { DisplayItem } from './displayList';
import { inkOnWhite, type ColorResolver } from './palette';
import { applyProjection, type Projection } from './projection';
import { strokePath } from './strokePath';

type MarkElement = StrokeElement | AnnotationElement;
export type MarkItem = DisplayItem<MarkElement>;

const HALO_WIDTH = 7;

export function isMarkItem(item: DisplayItem): item is MarkItem {
  return item.element.type === 'stroke' || item.element.type === 'annotation';
}

export function paintMarks(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly MarkItem[],
  resolveColor: ColorResolver,
): void {
  for (const pass of ['highlight', 'ink', 'annotation'] as const) {
    for (const { element, opacity, at, onPage, scale } of items) {
      if (paintPass(element) !== pass) continue;
      const color = (onPage ? inkOnWhite : resolveColor)(element.color);
      applyProjection(context, projection, at, scale);
      context.globalAlpha =
        element.type === 'stroke' && element.opacity !== undefined
          ? opacity * element.opacity
          : opacity;
      if (element.type === 'stroke') {
        context.fillStyle = color;
        context.fill(strokePath(element));
      } else {
        paintAnnotation(context, element, color);
      }
    }
  }
  context.globalAlpha = 1;
}

export function paintMarksOnWhite(
  context: CanvasRenderingContext2D,
  projection: Projection,
  elements: readonly CanvasElement[],
): void {
  const items = elements.map((element): DisplayItem => ({
    element,
    opacity: 1,
    at: { x: element.x, y: element.y },
    bounds: element,
    onPage: true,
    selected: false,
  }));
  paintMarks(context, projection, items.filter(isMarkItem), inkOnWhite);
}

export function paintSelectionHalo(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly MarkItem[],
  color: string,
): void {
  context.strokeStyle = color;
  context.lineJoin = 'round';
  for (const { element, at, selected, scale } of items) {
    if (!selected || element.type !== 'stroke') continue;
    applyProjection(context, projection, at, scale);
    context.lineWidth = HALO_WIDTH / (scale ?? 1);
    context.stroke(strokePath(element));
  }
}

export function paintPass(element: MarkElement): 'highlight' | 'ink' | 'annotation' {
  if (element.type === 'stroke') return element.tool === 'highlighter' ? 'highlight' : 'ink';
  return element.style === 'highlight' ? 'highlight' : 'annotation';
}

function paintAnnotation(
  context: CanvasRenderingContext2D,
  annotation: AnnotationElement,
  color: string,
): void {
  if (annotation.style === 'highlight') {
    const { box, opacity } = highlightFill(annotation);
    context.globalAlpha *= opacity;
    context.fillStyle = color;
    context.fillRect(box.x, box.y, box.width, box.height);
    return;
  }
  context.strokeStyle = color;
  context.lineWidth = annotationLineWidth(annotation);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  for (const line of annotationLines(annotation)) {
    line.forEach((point, index) => {
      if (index === 0) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    });
  }
  context.stroke();
}
