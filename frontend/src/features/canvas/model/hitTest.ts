import { annotationLines, annotationLineWidth } from './annotation';
import {
  inflateRect,
  polygonContainsPoint,
  rectContainsPoint,
  rectFromPoints,
  rectsIntersect,
  rectUnion,
  segmentDistance,
} from './geometry';
import { sceneElements } from './elements';
import { moveOntoPaper } from './paper';
import { forEachSample } from './stroke';
import type {
  AnnotationElement,
  CanvasElement,
  ElementId,
  Point,
  Rect,
  SceneData,
  StrokeElement,
} from './types';

const LASSO_COVERAGE = 0.5;

export function marksAlongPath(scene: SceneData, a: Point, b: Point, radius: number): ElementId[] {
  const swept = inflateRect(rectFromPoints(a, b), radius);
  return sceneElements(scene)
    .filter((element) => {
      if (element.locked) return false;
      if (element.type === 'annotation') return annotationTouched(element, a, b, radius);
      return (
        element.type === 'stroke' &&
        rectsIntersect(swept, inflateRect(element, 1)) &&
        strokeWithin(element, a, b, radius + element.size / 2)
      );
    })
    .map((element) => element.id);
}

export function elementAtPoint(
  scene: SceneData,
  point: Point,
  tolerance: number,
): CanvasElement | undefined {
  const candidates = sceneElements(scene).filter(
    (element) => !element.locked && rectContainsPoint(inflateRect(element, tolerance), point),
  );

  return (
    candidates.findLast(
      (element) =>
        element.type === 'stroke' &&
        strokeWithin(element, point, point, tolerance + element.size / 2),
    ) ??
    candidates.findLast((element) => element.type !== 'stroke' && rectContainsPoint(element, point))
  );
}

export function elementsInLasso(scene: SceneData, polygon: readonly Point[]): ElementId[] {
  const loop = rectUnion(polygon.map((point) => ({ ...point, width: 0, height: 0 })));
  if (!loop) return [];
  const elements = sceneElements(scene).filter((element) => !element.locked);
  const enclosed = elements.filter((element) => {
    if (!rectsIntersect(loop, inflateRect(element, 1))) return false;
    const points = element.type === 'stroke' ? inkPoints(element) : rectGrid(element);
    const inside = points.filter((point) => polygonContainsPoint(polygon, point)).length;
    return inside >= points.length * LASSO_COVERAGE;
  });

  const sizes = countGroups(elements);
  const wholeGroups = new Set<string | undefined>();
  for (const [groupId, count] of countGroups(enclosed)) {
    if (count >= (sizes.get(groupId) ?? 0) * LASSO_COVERAGE) wholeGroups.add(groupId);
  }
  const selected = new Set(enclosed);
  return elements
    .filter((element) => selected.has(element) || wholeGroups.has(element.groupId))
    .map((element) => element.id);
}

function countGroups(elements: readonly CanvasElement[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { groupId } of elements) {
    if (groupId !== undefined) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return counts;
}

function strokeWithin(stroke: StrokeElement, a: Point, b: Point, reach: number): boolean {
  return polylineWithin(strokePoints(stroke), a, b, reach);
}

function annotationTouched(mark: AnnotationElement, a: Point, b: Point, radius: number): boolean {
  if (mark.style === 'highlight') {
    return rectsIntersect(inflateRect(rectFromPoints(a, b), radius), mark);
  }
  const toLocal = (point: Point) => ({ x: point.x - mark.x, y: point.y - mark.y });
  const reach = radius + annotationLineWidth(mark) / 2;
  return annotationLines(mark).some((line) => polylineWithin(line, toLocal(a), toLocal(b), reach));
}

function polylineWithin(line: readonly Point[], a: Point, b: Point, reach: number): boolean {
  return line.some(
    (point, index) => segmentDistance(line[index - 1] ?? point, point, a, b) <= reach,
  );
}

function strokePoints(stroke: StrokeElement): Point[] {
  const points: Point[] = [];
  forEachSample(stroke.points, (x, y) => points.push({ x: stroke.x + x, y: stroke.y + y }));
  return points;
}

function inkPoints(stroke: StrokeElement): Point[] {
  return strokePoints(stroke).map((point) => moveOntoPaper(point, stroke));
}

function rectGrid(rect: Rect): Point[] {
  const steps = [0, 0.5, 1];
  return steps.flatMap((fy) =>
    steps.map((fx) => ({ x: rect.x + rect.width * fx, y: rect.y + rect.height * fy })),
  );
}
