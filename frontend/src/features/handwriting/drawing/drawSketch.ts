import { rectUnion } from '@/features/canvas/model/geometry';
import type {
  InkColor,
  Point,
  Size,
  SketchArrowItem,
  SketchCircleItem,
  SketchGridItem,
  SketchItem,
  SketchLineItem,
  SketchPolygonItem,
  SketchRectItem,
  SketchSpec,
  SketchTextItem,
  StrokeElement,
} from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { parseColorToken } from '@/shared/lib/inkColor';
import type { Handwriting, HandwritingStyle } from '../index';
import { combine, lineArt, scaleBox, type Box, type Placed } from '../layout/box';
import { writeText } from '../layout/writeText';
import { Hand } from '../pen/Hand';
import type { PenLine } from '../pen/line';
import { arrowhead, loop, looseLine, loosePolyline } from '../pen/shapes';
import { toStrokes } from '../pen/toStrokes';

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const MIN_TEXT_SIZE = 10;
const CELL_FONT_RATIO = 0.56;
const CELL_TEXT_PADDING = 0.82;

interface SketchCanvas {
  spec: SketchSpec;
  scale: number;
  offsetX: number;
  offsetY: number;
  wobbleSize: number;
  letterHeight: number;
  defaultColor: InkColor;
  hand: Hand;
}

export function drawSketch(
  spec: SketchSpec,
  style: HandwritingStyle,
  target: Size,
  crisp = false,
): Handwriting {
  if (
    spec.items.length === 0 ||
    !isPositiveFinite(spec.width) ||
    !isPositiveFinite(spec.height) ||
    !isPositiveFinite(target.width) ||
    !isPositiveFinite(target.height)
  ) {
    return { strokes: [], size: { width: 0, height: 0 } };
  }

  const scale = Math.min(target.width / spec.width, target.height / spec.height);
  const offsetX = (target.width - spec.width * scale) / 2;
  const offsetY = (target.height - spec.height * scale) / 2;
  const effectiveStyle: HandwritingStyle = crisp ? { ...style, slant: 0 } : style;
  const hand = new Hand(JSON.stringify(spec), effectiveStyle.slant);
  const letterHeight = Math.max(MIN_TEXT_SIZE, style.letterHeight);
  const wobbleSize = crisp ? Math.max(2, letterHeight * 0.2) : letterHeight;

  const ctx: SketchCanvas = {
    spec,
    scale,
    offsetX,
    offsetY,
    wobbleSize,
    letterHeight,
    defaultColor: style.color,
    hand,
  };

  const parts: Placed[] = [];
  for (const item of spec.items) {
    parts.push(...drawItem(item, ctx));
  }

  const combined = combine(parts);
  if (combined.lines.length === 0) {
    return { strokes: [], size: { width: 0, height: 0 } };
  }

  const strokes = toStrokes(combined.lines, effectiveStyle, hand);
  return normalizeHandwriting(strokes);
}

function drawItem(item: SketchItem, ctx: SketchCanvas): Placed[] {
  switch (item.kind) {
    case 'grid':
      return drawGrid(item, ctx);
    case 'line':
      return drawLine(item, ctx);
    case 'arrow':
      return drawArrow(item, ctx);
    case 'rect':
      return drawRect(item, ctx);
    case 'circle':
      return drawCircle(item, ctx);
    case 'polygon':
      return drawPolygon(item, ctx);
    case 'text':
      return drawText(item, ctx);
    default:
      return assertNever(item);
  }
}

function drawGrid(item: SketchGridItem, ctx: SketchCanvas): Placed[] {
  const rows = Math.floor(item.rows);
  const cols = Math.floor(item.cols);
  const rawWidth = item.width ?? ctx.spec.width;
  const rawHeight = item.height ?? ctx.spec.height;
  if (rows < 1 || cols < 1 || !isPositiveFinite(rawWidth) || !isPositiveFinite(rawHeight)) {
    return [];
  }

  const gx = mapX(item.x ?? 0, ctx);
  const gy = mapY(item.y ?? 0, ctx);
  const gw = rawWidth * ctx.scale;
  const gh = rawHeight * ctx.scale;
  const cellW = gw / cols;
  const cellH = gh / rows;
  const color = resolveColor(item.color, ctx.defaultColor);

  const lines: PenLine[] = [];
  for (let col = 1; col < cols; col += 1) {
    const x = gx + col * cellW;
    lines.push(
      withColor(looseLine({ x, y: gy }, { x, y: gy + gh }, ctx.wobbleSize, ctx.hand), color),
    );
  }
  for (let row = 1; row < rows; row += 1) {
    const y = gy + row * cellH;
    lines.push(
      withColor(looseLine({ x: gx, y }, { x: gx + gw, y }, ctx.wobbleSize, ctx.hand), color),
    );
  }
  if (item.outerBorder === true) {
    lines.push(
      withColor(
        looseLine({ x: gx, y: gy }, { x: gx + gw, y: gy }, ctx.wobbleSize, ctx.hand),
        color,
      ),
      withColor(
        looseLine({ x: gx, y: gy + gh }, { x: gx + gw, y: gy + gh }, ctx.wobbleSize, ctx.hand),
        color,
      ),
      withColor(
        looseLine({ x: gx, y: gy }, { x: gx, y: gy + gh }, ctx.wobbleSize, ctx.hand),
        color,
      ),
      withColor(
        looseLine({ x: gx + gw, y: gy }, { x: gx + gw, y: gy + gh }, ctx.wobbleSize, ctx.hand),
        color,
      ),
    );
  }

  const parts: Placed[] = lines.length > 0 ? [lineArt(lines)] : [];
  const baseFontSize = Math.max(MIN_TEXT_SIZE, Math.min(cellW, cellH) * CELL_FONT_RATIO);

  for (const cell of item.cells ?? []) {
    if (
      !Number.isInteger(cell.row) ||
      !Number.isInteger(cell.col) ||
      cell.row < 0 ||
      cell.row >= rows ||
      cell.col < 0 ||
      cell.col >= cols
    ) {
      continue;
    }
    const text = cell.text.trim();
    if (!text) continue;
    const cellColor = resolveColor(cell.color, color);
    const box = fitInsideBox(
      writeText(text, { size: baseFontSize, color: cellColor }, ctx.hand),
      cellW * CELL_TEXT_PADDING,
      cellH * CELL_TEXT_PADDING,
    );
    parts.push(
      placeCentered(box, {
        x: gx + (cell.col + 0.5) * cellW,
        y: gy + (cell.row + 0.5) * cellH,
      }),
    );
  }

  return parts;
}

function drawLine(item: SketchLineItem, ctx: SketchCanvas): Placed[] {
  const from = mapPoint(item.x1, item.y1, ctx);
  const to = mapPoint(item.x2, item.y2, ctx);
  const color = resolveColor(item.color, ctx.defaultColor);
  return [lineArt([withColor(looseLine(from, to, ctx.wobbleSize, ctx.hand), color)])];
}

function drawArrow(item: SketchArrowItem, ctx: SketchCanvas): Placed[] {
  const from = mapPoint(item.x1, item.y1, ctx);
  const to = mapPoint(item.x2, item.y2, ctx);
  const color = resolveColor(item.color, ctx.defaultColor);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  const lines: PenLine[] = [withColor(looseLine(from, to, ctx.wobbleSize, ctx.hand), color)];
  if (length > 0) {
    const angle = Math.atan2(dy, dx);
    const headSize = Math.min(Math.max(14, ctx.letterHeight * 1.1), length * 0.8);
    lines.push(withColor(arrowhead(to, angle, headSize, ctx.hand), color));
  }

  const parts: Placed[] = [lineArt(lines)];
  const label = item.label?.trim();
  if (label) {
    const labelSize = Math.max(MIN_TEXT_SIZE, ctx.letterHeight * 0.85);
    const box = writeText(label, { size: labelSize, color }, ctx.hand);
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    let nx = 0;
    let ny = -1;
    if (length > 0) {
      nx = -dy / length;
      ny = dx / length;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const offset = Math.max(labelSize * 0.75, (box.ascent + box.descent) * 0.65);
    parts.push(placeCentered(box, { x: midX + nx * offset, y: midY + ny * offset }));
  }

  return parts;
}

function drawRect(item: SketchRectItem, ctx: SketchCanvas): Placed[] {
  if (!isPositiveFinite(item.width) || !isPositiveFinite(item.height)) return [];
  const x = mapX(item.x, ctx);
  const y = mapY(item.y, ctx);
  const width = item.width * ctx.scale;
  const height = item.height * ctx.scale;
  const color = resolveColor(item.color, ctx.defaultColor);

  const corners: Point[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];
  const parts: Placed[] = [
    lineArt([withColor(loosePolyline(corners, ctx.wobbleSize, ctx.hand), color)]),
  ];

  const label = item.label?.trim();
  if (label) {
    const box = fitInsideBox(
      writeText(label, { size: ctx.letterHeight, color }, ctx.hand),
      width * 0.84,
      height * 0.84,
    );
    parts.push(placeCentered(box, { x: x + width / 2, y: y + height / 2 }));
  }

  return parts;
}

function drawCircle(item: SketchCircleItem, ctx: SketchCanvas): Placed[] {
  const rawRy = item.ry ?? item.rx;
  if (!isPositiveFinite(item.rx) || !isPositiveFinite(rawRy)) return [];
  const center = mapPoint(item.cx, item.cy, ctx);
  const rx = item.rx * ctx.scale;
  const ry = rawRy * ctx.scale;
  const color = resolveColor(item.color, ctx.defaultColor);

  const parts: Placed[] = [
    lineArt([
      withColor(loop(center, { width: 2 * rx, height: 2 * ry }, ctx.wobbleSize, ctx.hand), color),
    ]),
  ];

  const label = item.label?.trim();
  if (label) {
    const box = fitInsideBox(
      writeText(label, { size: ctx.letterHeight, color }, ctx.hand),
      2 * rx * 0.76,
      2 * ry * 0.76,
    );
    parts.push(placeCentered(box, center));
  }

  return parts;
}

function drawPolygon(item: SketchPolygonItem, ctx: SketchCanvas): Placed[] {
  if (item.points.length < 2) return [];
  const mapped = item.points.map(([px, py]) => mapPoint(px, py, ctx));
  const shouldClose = item.closed !== false && mapped.length >= 3;
  const corners = shouldClose ? [...mapped, mapped[0]!] : mapped;
  const color = resolveColor(item.color, ctx.defaultColor);

  const parts: Placed[] = [
    lineArt([withColor(loosePolyline(corners, ctx.wobbleSize, ctx.hand), color)]),
  ];

  const label = item.label?.trim();
  if (label) {
    const sum = mapped.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), {
      x: 0,
      y: 0,
    });
    const centroid: Point = { x: sum.x / mapped.length, y: sum.y / mapped.length };
    const box = writeText(label, { size: ctx.letterHeight, color }, ctx.hand);
    parts.push(placeCentered(box, centroid));
  }

  return parts;
}

function drawText(item: SketchTextItem, ctx: SketchCanvas): Placed[] {
  const text = item.text.trim();
  if (!text) return [];
  const point = mapPoint(item.x, item.y, ctx);
  const color = resolveColor(item.color, ctx.defaultColor);
  const box = writeText(text, { size: ctx.letterHeight, color }, ctx.hand);
  return [{ box, x: point.x, y: point.y + box.ascent }];
}

function resolveColor(raw: string | undefined, fallback: InkColor): InkColor {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower === 'default') return fallback;
  if (lower === 'blue' || lower === 'ink.blue') return 'ink.blue';
  if (lower === 'red' || lower === 'ink.red') return 'ink.red';
  if (lower === 'green' || lower === 'ink.green') return 'ink.green';
  if (lower === 'orange' || lower === 'ink.orange') return 'ink.orange';
  if (HEX_COLOR.test(trimmed)) return trimmed;
  return parseColorToken(trimmed) ?? fallback;
}

function withColor(line: PenLine, color: InkColor): PenLine {
  return { ...line, color };
}

function mapX(x: number, ctx: SketchCanvas): number {
  return ctx.offsetX + x * ctx.scale;
}

function mapY(y: number, ctx: SketchCanvas): number {
  return ctx.offsetY + y * ctx.scale;
}

function mapPoint(x: number, y: number, ctx: SketchCanvas): Point {
  return { x: mapX(x, ctx), y: mapY(y, ctx) };
}

function fitInsideBox(box: Box, maxWidth: number, maxHeight: number): Box {
  const boxHeight = box.ascent + box.descent;
  const fitX = box.width > 0 && maxWidth > 0 ? maxWidth / box.width : 1;
  const fitY = boxHeight > 0 && maxHeight > 0 ? maxHeight / boxHeight : 1;
  const fit = Math.min(1, fitX, fitY);
  return fit < 1 ? scaleBox(box, fit) : box;
}

function placeCentered(box: Box, center: Point): Placed {
  return {
    box,
    x: center.x - box.width / 2,
    y: center.y + (box.ascent - box.descent) / 2,
  };
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function normalizeHandwriting(strokes: StrokeElement[]): Handwriting {
  const bounds = rectUnion(strokes) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    strokes: strokes.map((stroke) => ({
      ...stroke,
      x: stroke.x - bounds.x,
      y: stroke.y - bounds.y,
    })),
    size: { width: bounds.width, height: bounds.height },
  };
}
