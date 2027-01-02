import { annotationLines, annotationLineWidth, highlightFill } from '../model/annotation';
import { smoothClosedCurve } from '../model/curve';
import { inkOutline } from '../model/stroke';
import type { AnnotationElement, CanvasElement, Point, Rect, StrokeElement } from '../model/types';
import { inkOnWhite } from './palette';
import { paintPass } from './paintMarks';

export type PathStep =
  | { kind: 'move' | 'line'; to: Point }
  | { kind: 'quadratic'; control: Point; to: Point }
  | { kind: 'close' };

export interface MarkShape {
  steps: PathStep[];
  color: string;

  opacity: number;

  lineWidth?: number;
}

type MarkElement = StrokeElement | AnnotationElement;

export function marksInPaintOrder(elements: readonly CanvasElement[]): MarkElement[] {
  const marks = elements.filter(
    (element): element is MarkElement => element.type === 'stroke' || element.type === 'annotation',
  );
  return (['highlight', 'ink', 'annotation'] as const).flatMap((pass) =>
    marks.filter((element) => paintPass(element) === pass),
  );
}

export function markShapes(mark: MarkElement): MarkShape[] {
  return mark.type === 'stroke' ? strokeShapes(mark) : annotationShapes(mark);
}

function strokeShapes(stroke: StrokeElement): MarkShape[] {
  const curve = smoothClosedCurve(inkOutline(stroke));
  if (!curve) return [];
  const at = offsetBy(stroke);
  const steps: PathStep[] = [
    { kind: 'move', to: at(curve.start) },
    ...curve.segments.map(({ control, end }): PathStep => ({
      kind: 'quadratic',
      control: at(control),
      to: at(end),
    })),
    { kind: 'close' },
  ];
  return [{ steps, color: inkOnWhite(stroke.color), opacity: stroke.opacity ?? 1 }];
}

function annotationShapes(annotation: AnnotationElement): MarkShape[] {
  const color = inkOnWhite(annotation.color);
  const at = offsetBy(annotation);
  if (annotation.style === 'highlight') {
    const { box, opacity } = highlightFill(annotation);
    const steps = rectSteps({ ...box, ...at(box) });
    return [{ steps, color, opacity }];
  }
  const lineWidth = annotationLineWidth(annotation);
  return annotationLines(annotation).map((line) => ({
    steps: line.map((point, index) => ({ kind: index === 0 ? 'move' : 'line', to: at(point) })),
    color,
    opacity: 1,
    lineWidth,
  }));
}

function offsetBy(origin: Point): (point: Point) => Point {
  return ({ x, y }) => ({ x: origin.x + x, y: origin.y + y });
}

function rectSteps({ x, y, width, height }: Rect): PathStep[] {
  return [
    { kind: 'move', to: { x, y } },
    { kind: 'line', to: { x: x + width, y } },
    { kind: 'line', to: { x: x + width, y: y + height } },
    { kind: 'line', to: { x, y: y + height } },
    { kind: 'close' },
  ];
}
