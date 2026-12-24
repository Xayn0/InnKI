/** Pure hit testing for the eraser (path vs. marks), taps (point) and the lasso (polygon). */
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

/** An element belongs to a lasso when at least this share of it lies inside the loop. */
const LASSO_COVERAGE = 0.5;

/**
 * Marks (strokes and AI annotations) touched by an eraser of `radius` moving from `a` to `b`.
 * Text, blocks and images are deleted through the lasso instead, so that rubbing out ink on top
 * of an AI result does not take the result with it.
 */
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

/** The topmost unlocked element at a point; `tolerance` makes thin ink easier to tap. */
export function elementAtPoint(
  scene: SceneData,
  point: Point,
  tolerance: number,
): CanvasElement | undefined {
  const candidates = sceneElements(scene).filter(
    (element) => !element.locked && rectContainsPoint(inflateRect(element, tolerance), point),
  );
  // Ink is painted above everything else, so it wins over a block or image underneath.
  return (
    candidates.findLast(
      (element) =>
        element.type === 'stroke' &&
        strokeWithin(element, point, point, tolerance + element.size / 2),
    ) ??
    candidates.findLast((element) => element.type !== 'stroke' && rectContainsPoint(element, point))
  );
}

/**
 * Unlocked elements that lie mostly inside the lasso polygon, in paint order. A result that the AI has
 * written in many strokes is selected as a whole when the loop holds most of them. A smaller loop
 * picks out single ones.
 */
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

/** How many elements each group has. */
function countGroups(elements: readonly CanvasElement[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { groupId } of elements) {
    if (groupId !== undefined) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return counts;
}

/** Whether the pen path comes within `reach` of the segment a-b. */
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

/** The stroke's samples in world coordinates. */
function strokePoints(stroke: StrokeElement): Point[] {
  const points: Point[] = [];
  forEachSample(stroke.points, (x, y) => points.push({ x: stroke.x + x, y: stroke.y + y }));
  return points;
}

/** As `strokePoints`, but where the pen went over the edge of the paper, the ink ends with the box. */
function inkPoints(stroke: StrokeElement): Point[] {
  return strokePoints(stroke).map((point) => moveOntoPaper(point, stroke));
}

/** A 3x3 grid of points standing in for the area of a box-shaped element. */
function rectGrid(rect: Rect): Point[] {
  const steps = [0, 0.5, 1];
  return steps.flatMap((fy) =>
    steps.map((fx) => ({ x: rect.x + rect.width * fx, y: rect.y + rect.height * fy })),
  );
}
