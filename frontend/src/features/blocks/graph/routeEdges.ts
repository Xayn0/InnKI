/**
 * Turns links between placed nodes into drawable edges that stay readable:
 * - edges bend around nodes they do not belong to,
 * - opposite and parallel edges are drawn side by side,
 * - self-loops go where the node has the most free space,
 * - labels move along their edge until they cover neither a node nor another label.
 */
import { inflateRect, intersection, rectArea } from '@/features/canvas/model/geometry';
import type { Point, Rect } from '@/features/canvas/model/types';
import { bentLine, pointAt, samplePoints, subcurve, toPath, type Curve } from './curve';
import { edgeLabelSize } from './labels';
import type { EdgeDrawing, EdgeLabel, Link, PlacedNode } from './types';

const ARROW_LENGTH = 10;
const ARROW_HALF_WIDTH = 4.5;
/** Space between an arrow tip and the outline of its node. */
const ARROW_GAP = 2;
/** Distance between edges that connect the same two nodes. */
const PARALLEL_GAP = 30;
const LOOP_HEIGHT = 40;
/** Free space kept between an edge and the nodes it passes. */
const CLEARANCE = 7;
/** Bends to try for a single edge, as a share of its length. */
const BENDS = [0, 0.12, -0.12, 0.2, -0.2, 0.3, -0.3, 0.42, -0.42];
/** Denser graphs get straight edges: nothing could avoid all nodes, and trying takes seconds. */
const MAX_ROUTED_EDGES = 300;
/** Label positions to try, as a share of the edge length. */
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

/** Automata often have several labels on one loop: draw one loop with "a, b". */
function mergeLoops(loops: readonly Link[]): Link[] {
  const labels = new Map<number, string[]>();
  for (const { from, label } of loops) {
    labels.set(from, [...(labels.get(from) ?? []), ...(label ? [label] : [])]);
  }
  return [...labels].map(([node, texts]) => ({ from: node, to: node, label: texts.join(', ') }));
}

/* ------------------------------------------- Curves ------------------------------------------- */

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
    // "Left" flips with the direction, so opposite edges need opposite signs to differ.
    return bentLine(from.center, to.center, link.from < link.to ? offset : -offset);
  }

  if (lines.length > MAX_ROUTED_EDGES) return bentLine(from.center, to.center, 0);
  const others = nodes.filter((node) => node !== from && node !== to);
  const length = Math.hypot(to.center.x - from.center.x, to.center.y - from.center.y);
  const candidates = BENDS.map((bend) => bentLine(from.center, to.center, bend * length));
  // The straight line comes first, so it wins unless it hits a node. There is always a candidate.
  return leastBy(candidates, (curve) => countCollisions(curve, others))!;
}

function countCollisions(curve: Curve, nodes: readonly PlacedNode[]): number {
  const points = samplePoints(curve, 40);
  return nodes.filter((node) => points.some((point) => distanceToNode(point, node) < CLEARANCE))
    .length;
}

/** The direction (in radians) in the middle of the widest gap between a node's edges. */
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
  // There is a gap after every angle, and at least one angle.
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
  // Control points this far out put the top of the loop about LOOP_HEIGHT above the node.
  const reach = border + LOOP_HEIGHT * 1.35;
  return [center, towards(direction - 0.5, reach), towards(direction + 0.5, reach), center];
}

/* ----------------------------------------- Drawing -------------------------------------------- */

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

/** Curve parameter where the curve first is `gap` away from the node it starts in. */
function leaveNode(curve: Curve, node: PlacedNode, gap: number): number {
  return findCrossing((t) => distanceToNode(pointAt(curve, t), node) > gap);
}

/** Curve parameter where the curve last is `gap` away from the node it ends in. */
function enterNode(curve: Curve, node: PlacedNode, gap: number): number {
  return 1 - findCrossing((t) => distanceToNode(pointAt(curve, 1 - t), node) > gap);
}

/** The smallest t in 0..0.5 for which `isOutside` holds: a coarse scan, then bisection. */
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

/* ------------------------------------------- Labels ------------------------------------------- */

/** Just outside the far end of a loop, where it hides neither the loop nor the node. */
function labelBeyondLoop(text: string, curve: Curve): EdgeLabel {
  const size = edgeLabelSize(text);
  const [center] = curve;
  const top = pointAt(curve, 0.5);
  const length = Math.hypot(top.x - center.x, top.y - center.y) || 1;
  const out = { x: (top.x - center.x) / length, y: (top.y - center.y) / length };
  // Half the label's extent in that direction, so that its near edge touches the loop.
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
  // LABEL_POSITIONS is not empty.
  return { text, box: leastBy(boxes, covered)! };
}

/* -------------------------------------------- Nodes ------------------------------------------- */

/** Distance from a point to the outline of a capsule-shaped node; negative inside. */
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

/** The first item with the lowest cost. */
function leastBy<T>(items: readonly T[], cost: (item: T) => number): T | undefined {
  let best: { item: T; cost: number } | undefined;
  for (const item of items) {
    const itemCost = cost(item);
    if (!best || itemCost < best.cost) best = { item, cost: itemCost };
  }
  return best?.item;
}
