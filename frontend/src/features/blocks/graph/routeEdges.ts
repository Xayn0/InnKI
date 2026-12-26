import { inflateRect, intersection, rectArea } from '@/features/canvas/model/geometry';
import type { Point, Rect } from '@/features/canvas/model/types';
import { bentLine, pointAt, samplePoints, subcurve, toPath, type Curve } from './curve';
import { edgeLabelSize } from './labels';
import type { EdgeDrawing, EdgeLabel, Link, PlacedNode } from './types';

const ARROW_LENGTH = 10;
const ARROW_HALF_WIDTH = 4.5;

const ARROW_GAP = 2;

const PARALLEL_GAP = 30;
const LOOP_HEIGHT = 40;

const CLEARANCE = 7;

const BENDS = [0, 0.12, -0.12, 0.2, -0.2, 0.3, -0.3, 0.42, -0.42];

const MAX_ROUTED_EDGES = 300;

const LABEL_POSITIONS = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];

export function routeEdges(
  nodes: readonly PlacedNode[],
  links: readonly Link[],
  directed: boolean,
): EdgeDrawing[] {
  const loops = mergeLoops(links.filter((link) => link.from === link.to));
  const lines = links.filter((link) => link.from !== link.to);
  const occupied = nodes.map(nodeBox);

  return [...lines, ...loops].flatMap((link) => {
    const from = nodes[link.from];
    const to = nodes[link.to];
    if (!from || !to) return [];
    const isLoop = from === to;
    const curve = isLoop
      ? loopCurve(from, freeDirection(link.from, from, nodes, lines))
      : lineCurve(link, lines, nodes, from, to);
    const drawing = drawEdge(curve, from, to, directed);
    if (!link.label) return [drawing];

    const label = isLoop
      ? labelBeyondLoop(link.label, curve)
      : labelOnLine(link.label, curve, occupied);
    occupied.push(label.box);
    return [{ ...drawing, label }];
  });
}

function mergeLoops(loops: readonly Link[]): Link[] {
  const labels = new Map<number, string[]>();
  for (const { from, label } of loops) {
    labels.set(from, [...(labels.get(from) ?? []), ...(label ? [label] : [])]);
  }
  return [...labels].map(([node, texts]) => ({ from: node, to: node, label: texts.join(', ') }));
}

function lineCurve(
  link: Link,
  lines: readonly Link[],
  nodes: readonly PlacedNode[],
  from: PlacedNode,
  to: PlacedNode,
): Curve {
  const siblings = lines.filter(
    (line) =>
      (line.from === link.from && line.to === link.to) ||
      (line.from === link.to && line.to === link.from),
  );
  if (siblings.length > 1) {
    const offset = (siblings.indexOf(link) - (siblings.length - 1) / 2) * PARALLEL_GAP;

    return bentLine(from.center, to.center, link.from < link.to ? offset : -offset);
  }

  if (lines.length > MAX_ROUTED_EDGES) return bentLine(from.center, to.center, 0);
  const others = nodes.filter((node) => node !== from && node !== to);
  const length = Math.hypot(to.center.x - from.center.x, to.center.y - from.center.y);
  const candidates = BENDS.map((bend) => bentLine(from.center, to.center, bend * length));

  return leastBy(candidates, (curve) => countCollisions(curve, others))!;
}

function countCollisions(curve: Curve, nodes: readonly PlacedNode[]): number {
  const points = samplePoints(curve, 40);
  return nodes.filter((node) => points.some((point) => distanceToNode(point, node) < CLEARANCE))
    .length;
}

function freeDirection(
  index: number,
  { center }: PlacedNode,
  nodes: readonly PlacedNode[],
  lines: readonly Link[],
): number {
  const angles = lines
    .flatMap(({ from, to }) => (from === index ? to : to === index ? from : []))
    .flatMap((neighbor) => nodes[neighbor] ?? [])
    .map((node) => Math.atan2(node.center.y - center.y, node.center.x - center.x))
    .toSorted((a, b) => a - b);
  const [first] = angles;
  if (first === undefined) return -Math.PI / 2;

  const gaps = angles.map((angle, i) => ({
    start: angle,
    end: angles[i + 1] ?? first + 2 * Math.PI,
  }));

  const widest = leastBy(gaps, (gap) => gap.start - gap.end)!;
  return (widest.start + widest.end) / 2;
}

function loopCurve(node: PlacedNode, direction: number): Curve {
  const { center } = node;
  const towards = (angle: number, distance: number): Point => ({
    x: center.x + Math.cos(angle) * distance,
    y: center.y + Math.sin(angle) * distance,
  });
  const border = distanceToBorder(node, direction);

  const reach = border + LOOP_HEIGHT * 1.35;
  return [center, towards(direction - 0.5, reach), towards(direction + 0.5, reach), center];
}

function drawEdge(curve: Curve, from: PlacedNode, to: PlacedNode, directed: boolean): EdgeDrawing {
  const start = leaveNode(curve, from, 0);
  if (!directed) {
    const visible = subcurve(curve, start, enterNode(curve, to, 0));
    return { path: toPath(visible), outline: samplePoints(visible, 12) };
  }

  const tip = pointAt(curve, enterNode(curve, to, ARROW_GAP));
  const lineEnd = enterNode(curve, to, ARROW_GAP + ARROW_LENGTH * 0.8);
  const visible = subcurve(curve, Math.min(start, lineEnd), lineEnd);
  return {
    path: toPath(visible),
    arrowhead: arrowhead(tip, pointAt(curve, lineEnd)),
    outline: samplePoints(visible, 12),
  };
}

function arrowhead(tip: Point, behind: Point): Point[] {
  const length = Math.hypot(tip.x - behind.x, tip.y - behind.y) || 1;
  const forward = { x: (tip.x - behind.x) / length, y: (tip.y - behind.y) / length };
  const corner = (side: number): Point => ({
    x: tip.x - forward.x * ARROW_LENGTH - forward.y * side,
    y: tip.y - forward.y * ARROW_LENGTH + forward.x * side,
  });
  return [tip, corner(ARROW_HALF_WIDTH), corner(-ARROW_HALF_WIDTH)];
}

function leaveNode(curve: Curve, node: PlacedNode, gap: number): number {
  return findCrossing((t) => distanceToNode(pointAt(curve, t), node) > gap);
}

function enterNode(curve: Curve, node: PlacedNode, gap: number): number {
  return 1 - findCrossing((t) => distanceToNode(pointAt(curve, 1 - t), node) > gap);
}

function findCrossing(isOutside: (t: number) => boolean): number {
  const step = 1 / 64;
  let outside = step;
  while (outside < 0.5 && !isOutside(outside)) outside += step;
  let inside = outside - step;
  for (let i = 0; i < 12; i++) {
    const middle = (inside + outside) / 2;
    if (isOutside(middle)) outside = middle;
    else inside = middle;
  }
  return outside;
}

function labelBeyondLoop(text: string, curve: Curve): EdgeLabel {
  const size = edgeLabelSize(text);
  const [center] = curve;
  const top = pointAt(curve, 0.5);
  const length = Math.hypot(top.x - center.x, top.y - center.y) || 1;
  const out = { x: (top.x - center.x) / length, y: (top.y - center.y) / length };

  const half = (Math.abs(out.x) * size.width + Math.abs(out.y) * size.height) / 2;
  const middle = { x: top.x + out.x * half, y: top.y + out.y * half };
  return { text, box: { ...size, x: middle.x - size.width / 2, y: middle.y - size.height / 2 } };
}

function labelOnLine(text: string, curve: Curve, occupied: readonly Rect[]): EdgeLabel {
  const size = edgeLabelSize(text);
  const boxes = LABEL_POSITIONS.map((t): Rect => {
    const point = pointAt(curve, t);
    return { ...size, x: point.x - size.width / 2, y: point.y - size.height / 2 };
  });
  const covered = (box: Rect) =>
    occupied.reduce((sum, other) => {
      const overlap = intersection(box, other);
      return overlap ? sum + rectArea(overlap) : sum;
    }, 0);

  return { text, box: leastBy(boxes, covered)! };
}

function distanceToNode(point: Point, { center, width, height }: PlacedNode): number {
  const straight = (width - height) / 2;
  const dx = Math.max(0, Math.abs(point.x - center.x) - straight);
  return Math.hypot(dx, point.y - center.y) - height / 2;
}

function distanceToBorder(node: PlacedNode, direction: number): number {
  let distance = node.height / 2;
  const at = (d: number): Point => ({
    x: node.center.x + Math.cos(direction) * d,
    y: node.center.y + Math.sin(direction) * d,
  });
  while (distanceToNode(at(distance), node) < 0) distance += 1;
  return distance;
}

function nodeBox({ center, width, height }: PlacedNode): Rect {
  return inflateRect({ x: center.x - width / 2, y: center.y - height / 2, width, height }, 3);
}

function leastBy<T>(items: readonly T[], cost: (item: T) => number): T | undefined {
  let best: { item: T; cost: number } | undefined;
  for (const item of items) {
    const itemCost = cost(item);
    if (!best || itemCost < best.cost) best = { item, cost: itemCost };
  }
  return best?.item;
}
