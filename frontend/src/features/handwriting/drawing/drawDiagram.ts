/** Draws a graph by hand: loops that do not quite close, and edges that nearly touch them. */
import { distance, rectCenter } from '@/features/canvas/model/geometry';
import type { Point, Size } from '@/features/canvas/model/types';
import { combine, lineArt, scaleBox, type Box, type Placed } from '../layout/box';
import { writeText } from '../layout/writeText';
import type { Hand } from '../pen/Hand';
import type { PenLine } from '../pen/line';
import { arrowhead, loop } from '../pen/shapes';
import type { Diagram } from './readDiagram';

/** All lengths are relative to the height of a capital. */
const NODE_SIZE = 2.1;
const NODE_PADDING = 1.1;
const EDGE_LABEL_SIZE = 0.85;
/** Space around the labels, which are written on the edges. */
const LABEL_MARGIN = 0.5;
/** One em of the typeset diagram. Its distances would look too wide by hand. */
const EM = 0.8;

const SAMPLES_PER_EDGE = 40;

/** An ellipse that edges do not enter. */
interface Obstacle extends Size {
  center: Point;
}

/** `size` is the height of a capital letter. A drawing that is too wide gets smaller letters. */
export function drawDiagram(diagram: Diagram, size: number, maxWidth: number, hand: Hand): Box {
  const scale = (EM * size) / (diagram.fontSize || 1);
  const onPage = ({ x, y }: Point): Point => ({
    x: (x - diagram.extent.x) * scale,
    y: (y - diagram.extent.y) * scale,
  });
  const parts: Placed[] = [];
  const obstacles: Obstacle[] = [];

  for (const { box, label } of diagram.nodes) {
    const text = writeText(label, { size }, hand);
    const width = Math.max(NODE_SIZE, text.width / size + NODE_PADDING) * size;
    const node = { center: onPage(rectCenter(box)), width, height: NODE_SIZE * size };
    obstacles.push(node);
    parts.push(lineArt([loop(node.center, node, size, hand)]));
    parts.push(centered(text, node.center, size, hand));
  }
  const labels = diagram.labels.map(({ center, text }) => {
    const box = writeText(text, { size: EDGE_LABEL_SIZE * size }, hand);
    const placed = centered(box, onPage(center), size, hand);
    const height = box.ascent + box.descent + LABEL_MARGIN * size;
    obstacles.push({ center: onPage(center), width: box.width + LABEL_MARGIN * size, height });
    return placed;
  });
  for (const { curve, isDirected } of diagram.edges) {
    parts.push(lineArt(drawEdge(curve.map(onPage), isDirected, obstacles, size, hand)));
  }

  const drawing = combine([...parts, ...labels]);
  return scaleBox(drawing, Math.min(1, maxWidth / (drawing.width || 1)));
}

/** `curve` is a Bézier curve from node to node. It leaves room for the labels on it. */
function drawEdge(
  curve: readonly Point[],
  isDirected: boolean,
  obstacles: readonly Obstacle[],
  size: number,
  hand: Hand,
): PenLine[] {
  const runs: Point[][] = [[]];
  for (let step = 0; step <= SAMPLES_PER_EDGE; step += 1) {
    const point = pointOnCurve(curve, step / SAMPLES_PER_EDGE);
    if (obstacles.some((obstacle) => isInside(point, obstacle))) runs.push([]);
    else runs.at(-1)?.push(point);
  }
  const lines = runs
    .filter((run) => run.length > 1)
    .map((run) => ({ points: relaxed(run, size, hand) }));

  const [before, tip] = lines.at(-1)?.points.slice(-2) ?? [];
  if (!isDirected || !before || !tip) return lines;
  const angle = Math.atan2(tip.y - before.y, tip.x - before.x);
  return [...lines, arrowhead(tip, angle, size, hand)];
}

/**
 * A hand aims for a few points of a curve and does not hit them exactly. The run must not be empty.
 */
function relaxed(run: readonly Point[], size: number, hand: Hand): Point[] {
  const last = run.length - 1;
  const length = distance(run[0]!, run[last]!);
  const parts = Math.min(6, Math.max(2, Math.round(length / (2 * size))));
  const sway = Math.min(0.08 * size, 0.02 * length);
  return Array.from({ length: parts + 1 }, (_, index) => {
    const { x, y } = run[Math.round((index / parts) * last)]!;
    return { x: x + hand.vary(sway), y: y + hand.vary(sway) };
  });
}

function centered(box: Box, center: Point, size: number, hand: Hand): Placed {
  return {
    box,
    x: center.x - box.width / 2 + hand.vary(0.08 * size),
    y: center.y + (box.ascent - box.descent) / 2 + hand.vary(0.08 * size),
  };
}

function isInside({ x, y }: Point, { center, width, height }: Obstacle): boolean {
  return ((x - center.x) / width) ** 2 + ((y - center.y) / height) ** 2 < 0.25;
}

/** De Casteljau's construction: halfway between points that are halfway, for any share t. */
function pointOnCurve(points: readonly Point[], t: number): Point {
  const [first, second, ...rest] = points;
  if (!first || !second) return first ?? { x: 0, y: 0 };
  const between = [second, ...rest].map((point, index) => {
    const before = points[index] ?? first;
    return { x: before.x + (point.x - before.x) * t, y: before.y + (point.y - before.y) * t };
  });
  return pointOnCurve(between, t);
}
