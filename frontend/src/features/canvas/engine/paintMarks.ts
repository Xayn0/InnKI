/** Paints strokes and AI annotations on a 2D canvas, for the screen and for snapshots. */
import { annotationLines, annotationLineWidth } from '../model/annotation';
import type { AnnotationElement, StrokeElement } from '../model/types';
import type { DisplayItem } from './displayList';
import { inkOnWhite, type ColorResolver } from './palette';
import { applyProjection, type Projection } from './projection';
import { strokePath } from './strokePath';

type MarkElement = StrokeElement | AnnotationElement;
export type MarkItem = DisplayItem<MarkElement>;

/** Opacity of an AI highlight whose color is not already a translucent highlighter color. */
const HIGHLIGHT_OPACITY = 0.22;
/** Kept within the margin that `paintedBounds` in displayList.ts allows for. */
const HALO_WIDTH = 7;

export function isMarkItem(item: DisplayItem): item is MarkItem {
  return item.element.type === 'stroke' || item.element.type === 'annotation';
}

/** Highlighters first, then ink, then AI marks, so text stays readable under a highlight. */
export function paintMarks(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly MarkItem[],
  resolveColor: ColorResolver,
): void {
  for (const pass of ['highlight', 'ink', 'annotation'] as const) {
    for (const { element, opacity, at, onPage } of items) {
      if (paintPass(element) !== pass) continue;
      const color = (onPage ? inkOnWhite : resolveColor)(element.color);
      applyProjection(context, projection, at);
      context.globalAlpha = opacity;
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

/** A soft outline around selected strokes, because the selection box may contain others too. */
export function paintSelectionHalo(
  context: CanvasRenderingContext2D,
  projection: Projection,
  items: readonly MarkItem[],
  color: string,
): void {
  context.strokeStyle = color;
  context.lineJoin = 'round';
  for (const { element, at, selected } of items) {
    if (!selected || element.type !== 'stroke') continue;
    applyProjection(context, projection, at);
    context.lineWidth = HALO_WIDTH;
    context.stroke(strokePath(element));
  }
}

function paintPass(element: MarkElement): 'highlight' | 'ink' | 'annotation' {
  if (element.type === 'stroke') return element.tool === 'highlighter' ? 'highlight' : 'ink';
  return element.style === 'highlight' ? 'highlight' : 'annotation';
}

function paintAnnotation(
  context: CanvasRenderingContext2D,
  annotation: AnnotationElement,
  color: string,
): void {
  if (annotation.style === 'highlight') {
    const isTranslucent = annotation.color.startsWith('ink.highlight');
    if (!isTranslucent) context.globalAlpha *= HIGHLIGHT_OPACITY;
    context.fillStyle = color;
    const { width, height } = annotation;
    const scale = annotation.scale ?? 1;
    context.fillRect(-3 * scale, -2 * scale, width + 6 * scale, height + 4 * scale);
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
