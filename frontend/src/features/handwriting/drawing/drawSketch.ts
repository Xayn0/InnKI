import { rectUnion } from '@/features/canvas/model/geometry';
import type {
  InkColor,
  InkTool,
  Point,
  Rect,
  Size,
  SketchArcItem,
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
import type { PenLine, PenPoint } from '../pen/line';
import { arrowhead, loop, looseLine, loosePolyline } from '../pen/shapes';
import { toStrokes } from '../pen/toStrokes';

export interface OverlayMapping {
  worldRect: Rect;
  widthPx: number;
  heightPx: number;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const MIN_TEXT_SIZE = 10;
const CELL_FONT_RATIO = 0.56;
const CELL_TEXT_PADDING = 0.82;
const DASH_PX = 8;
const GAP_PX = 6;
const ELLIPSE_STEPS = 64;

const SKETCH_LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  Delta: 'Δ',
  epsilon: 'ε',
  theta: 'θ',
  Theta: 'Θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  Pi: 'Π',
  rho: 'ρ',
  sigma: 'σ',
  Sigma: 'Σ',
  tau: 'τ',
  phi: 'φ',
  Phi: 'Φ',
  omega: 'ω',
  Omega: 'Ω',
  infty: '∞',
  times: '×',
  cdot: '·',
  neq: '≠',
  ne: '≠',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  approx: '≈',
  pm: '±',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  implies: '⇒',
  iff: '⇔',
  circ: '°',
  deg: '°',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  log: 'log',
  ln: 'ln',
  sqrt: '√',
};

interface StrokeStyleProps {
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

interface SketchCanvas {
  spec: SketchSpec;
  scaleX: number;
  scaleY: number;
  worldPerPx: number;
  offsetX: number;
  offsetY: number;
  wobbleSize: number;
  letterHeight: number;
  defaultColor: InkColor;
  hand: Hand;
  exact: boolean;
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
    scaleX: scale,
    scaleY: scale,
    worldPerPx: scale,
    offsetX,
    offsetY,
    wobbleSize,
    letterHeight,
    defaultColor: style.color,
    hand,
    exact: false,
  };

  const parts = renderItems(spec.items, ctx);
  const combined = combine(parts);
  if (combined.lines.length === 0) {
    return { strokes: [], size: { width: 0, height: 0 } };
  }

  const strokes = toStrokes(combined.lines, effectiveStyle, hand);
  return normalizeHandwriting(strokes);
}

export function drawOverlaySketch(
  spec: SketchSpec,
  mapping: OverlayMapping,
  style: HandwritingStyle,
): Handwriting {
  if (
    spec.items.length === 0 ||
    !isPositiveFinite(mapping.widthPx) ||
    !isPositiveFinite(mapping.heightPx) ||
    !isPositiveFinite(mapping.worldRect.width) ||
    !isPositiveFinite(mapping.worldRect.height)
  ) {
    return { strokes: [], size: { width: 0, height: 0 } };
  }

  const scaleX = mapping.worldRect.width / mapping.widthPx;
  const scaleY = mapping.worldRect.height / mapping.heightPx;
  const worldPerPx = (scaleX + scaleY) / 2;
  const effectiveStyle: HandwritingStyle = { ...style, slant: 0 };
  const hand = new Hand(JSON.stringify(spec), 0);
  const letterHeight = Math.max(MIN_TEXT_SIZE * worldPerPx, style.letterHeight);

  const ctx: SketchCanvas = {
    spec,
    scaleX,
    scaleY,
    worldPerPx,
    offsetX: mapping.worldRect.x,
    offsetY: mapping.worldRect.y,
    wobbleSize: 0,
    letterHeight,
    defaultColor: style.color,
    hand,
    exact: true,
  };

  const parts = renderItems(spec.items, ctx);
  const combined = combine(parts);
  if (combined.lines.length === 0) {
    return { strokes: [], size: { width: 0, height: 0 } };
  }

  const strokes = toStrokes(combined.lines, effectiveStyle, hand, { exact: true });
  const bounds = rectUnion(strokes) ?? { x: 0, y: 0, width: 0, height: 0 };
  return { strokes, size: { width: bounds.width, height: bounds.height } };
}

function renderItems(items: readonly SketchItem[], ctx: SketchCanvas): Placed[] {
  const parts: Placed[] = [];
  for (const item of items) {
    parts.push(...drawItem(item, ctx));
  }
  return parts;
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
    case 'arc':
      return drawArc(item, ctx);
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
  const gw = rawWidth * ctx.scaleX;
  const gh = rawHeight * ctx.scaleY;
  const cellW = gw / cols;
  const cellH = gh / rows;
  const color = resolveColor(item.color, ctx.defaultColor);

  const lines: PenLine[] = [];
  for (let col = 1; col < cols; col += 1) {
    const x = gx + col * cellW;
    lines.push(...styledSegment({ x, y: gy }, { x, y: gy + gh }, { color }, ctx));
  }
  for (let row = 1; row < rows; row += 1) {
    const y = gy + row * cellH;
    lines.push(...styledSegment({ x: gx, y }, { x: gx + gw, y }, { color }, ctx));
  }
  if (item.outerBorder === true) {
    lines.push(
      ...styledSegment({ x: gx, y: gy }, { x: gx + gw, y: gy }, { color }, ctx),
      ...styledSegment({ x: gx, y: gy + gh }, { x: gx + gw, y: gy + gh }, { color }, ctx),
      ...styledSegment({ x: gx, y: gy }, { x: gx, y: gy + gh }, { color }, ctx),
      ...styledSegment({ x: gx + gw, y: gy }, { x: gx + gw, y: gy + gh }, { color }, ctx),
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
    const text = normalizeSketchText(cell.text);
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
  return [lineArt(styledSegment(from, to, item, ctx))];
}

function drawArrow(item: SketchArrowItem, ctx: SketchCanvas): Placed[] {
  const from = mapPoint(item.x1, item.y1, ctx);
  const to = mapPoint(item.x2, item.y2, ctx);
  const color = resolveColor(item.color, ctx.defaultColor);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  const lines: PenLine[] = [...styledSegment(from, to, item, ctx)];
  if (length > 0) {
    const angle = Math.atan2(dy, dx);
    const headSize = Math.min(Math.max(14 * ctx.worldPerPx, ctx.letterHeight * 1.1), length * 0.8);
    const head = ctx.exact
      ? exactArrowhead(to, angle, headSize)
      : arrowhead(to, angle, headSize, ctx.hand);
    lines.push(applyLineStyle(head, { ...item, dashed: false }, ctx));
  }

  const parts: Placed[] = [lineArt(lines)];
  const label = item.label ? normalizeSketchText(item.label) : '';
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
  const width = item.width * ctx.scaleX;
  const height = item.height * ctx.scaleY;
  const color = resolveColor(item.color, ctx.defaultColor);

  const corners: Point[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];
  const parts: Placed[] = [lineArt(styledPolyline(corners, item, ctx))];

  const label = item.label ? normalizeSketchText(item.label) : '';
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
  const rx = item.rx * ctx.scaleX;
  const ry = rawRy * ctx.scaleY;
  const color = resolveColor(item.color, ctx.defaultColor);

  const baseLine: PenLine =
    ctx.exact || item.dashed
      ? { points: ellipsePoints(center, rx, ry, 0, Math.PI * 2, ELLIPSE_STEPS) }
      : loop(center, { width: 2 * rx, height: 2 * ry }, ctx.wobbleSize, ctx.hand);
  const parts: Placed[] = [lineArt(styledLines(baseLine, item, ctx))];

  const label = item.label ? normalizeSketchText(item.label) : '';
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

function drawArc(item: SketchArcItem, ctx: SketchCanvas): Placed[] {
  if (
    !isPositiveFinite(item.r) ||
    !Number.isFinite(item.startDeg) ||
    !Number.isFinite(item.endDeg)
  ) {
    return [];
  }
  const center = mapPoint(item.cx, item.cy, ctx);
  const rx = item.r * ctx.scaleX;
  const ry = item.r * ctx.scaleY;
  const startDeg = ((item.startDeg % 360) + 360) % 360;
  let endDeg: number;
  if (Math.abs(item.endDeg - item.startDeg) >= 360 - 1e-6) {
    endDeg = startDeg + 360;
  } else {
    endDeg = ((item.endDeg % 360) + 360) % 360;
    if (endDeg < startDeg && startDeg - endDeg > 180) endDeg += 360;
  }
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const sweep = Math.abs(endRad - startRad);
  if (sweep < 1e-6) return [];

  const steps = Math.min(
    ELLIPSE_STEPS,
    Math.max(8, Math.ceil((sweep / (Math.PI * 2)) * ELLIPSE_STEPS)),
  );
  const points = ellipsePoints(center, rx, ry, startRad, endRad, steps);
  const parts: Placed[] = [lineArt(styledLines({ points }, item, ctx))];

  const label = item.label ? normalizeSketchText(item.label) : '';
  if (label) {
    const color = resolveColor(item.color, ctx.defaultColor);
    const labelSize = Math.max(MIN_TEXT_SIZE, ctx.letterHeight * 0.85);
    const box = writeText(label, { size: labelSize, color }, ctx.hand);
    const midAngle = (startRad + endRad) / 2;
    const offsetR = Math.max(labelSize * 0.8, Math.min(rx, ry) * 0.25);
    const at: Point = {
      x: center.x + Math.cos(midAngle) * (rx + offsetR),
      y: center.y + Math.sin(midAngle) * (ry + offsetR),
    };
    parts.push(placeCentered(box, at));
  }

  return parts;
}

function drawPolygon(item: SketchPolygonItem, ctx: SketchCanvas): Placed[] {
  if (item.points.length < 2) return [];
  const mapped = item.points.map(([px, py]) => mapPoint(px, py, ctx));
  const shouldClose = item.closed !== false && mapped.length >= 3;
  const corners = shouldClose ? [...mapped, mapped[0]!] : mapped;
  const color = resolveColor(item.color, ctx.defaultColor);

  const parts: Placed[] = [lineArt(styledPolyline(corners, item, ctx))];

  const label = item.label ? normalizeSketchText(item.label) : '';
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
  const text = normalizeSketchText(item.text);
  if (!text) return [];
  const point = mapPoint(item.x, item.y, ctx);
  const color = resolveColor(item.color, ctx.defaultColor);
  const rawSize =
    item.fontSize !== undefined && isPositiveFinite(item.fontSize)
      ? item.fontSize * ctx.worldPerPx
      : ctx.letterHeight;
  const fontSize = ctx.exact
    ? Math.max(ctx.letterHeight * 0.72, rawSize)
    : Math.max(MIN_TEXT_SIZE, rawSize);
  const box = writeText(text, { size: fontSize, color }, ctx.hand);
  const offsetX =
    item.align === 'center' ? -box.width / 2 : item.align === 'right' ? -box.width : 0;
  return [{ box, x: point.x + offsetX, y: point.y + box.ascent }];
}

function styledSegment(
  from: Point,
  to: Point,
  props: StrokeStyleProps,
  ctx: SketchCanvas,
): PenLine[] {
  const base: PenLine = ctx.exact
    ? { points: [from, to] }
    : looseLine(from, to, ctx.wobbleSize, ctx.hand);
  return styledLines(base, props, ctx);
}

function styledPolyline(
  corners: readonly Point[],
  props: StrokeStyleProps,
  ctx: SketchCanvas,
): PenLine[] {
  const base: PenLine = ctx.exact
    ? {
        points: corners.map((point, index) =>
          index > 0 && index < corners.length - 1 ? { ...point, corner: true } : { ...point },
        ),
      }
    : loosePolyline(corners, ctx.wobbleSize, ctx.hand);
  return styledLines(base, props, ctx);
}

function styledLines(base: PenLine, props: StrokeStyleProps, ctx: SketchCanvas): PenLine[] {
  if (!props.dashed) return [applyLineStyle(base, props, ctx)];
  const dash = DASH_PX * ctx.worldPerPx;
  const gap = GAP_PX * ctx.worldPerPx;
  return splitDashed(base.points, dash, gap).map((points) =>
    applyLineStyle({ points }, props, ctx),
  );
}

function applyLineStyle(line: PenLine, props: StrokeStyleProps, ctx: SketchCanvas): PenLine {
  const color = resolveColor(props.color, ctx.defaultColor);
  const strokeWidth =
    props.strokeWidth !== undefined && isPositiveFinite(props.strokeWidth)
      ? props.strokeWidth * ctx.worldPerPx
      : undefined;
  const opacity =
    props.opacity !== undefined && Number.isFinite(props.opacity) && props.opacity >= 0
      ? Math.min(1, props.opacity)
      : undefined;
  return {
    ...line,
    color,
    ...(strokeWidth !== undefined ? { strokeWidth } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(props.tool !== undefined ? { tool: props.tool } : {}),
  };
}

const MAX_DASHES = 500;

function splitDashed(points: readonly PenPoint[], dash: number, gap: number): PenPoint[][] {
  if (points.length < 2 || dash <= 0) return points.length >= 2 ? [[...points]] : [];
  let totalLen = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    totalLen += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (totalLen <= 1e-6) return [];
  const period = dash + Math.max(0, gap);
  const scale = totalLen / period > MAX_DASHES ? totalLen / (period * MAX_DASHES) : 1;
  const stepDash = dash * scale;
  const stepGap = gap * scale;

  const dashes: PenPoint[][] = [];
  let drawing = true;
  let remaining = stepDash;
  let current: PenPoint[] = [{ ...points[0]! }];

  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen <= 1e-6) continue;

    let consumed = 0;
    while (consumed < segLen - 1e-6) {
      const step = Math.min(remaining, segLen - consumed);
      consumed += step;
      remaining -= step;
      const t = consumed / segLen;
      const atEnd = consumed >= segLen - 1e-6;
      const pt: PenPoint = {
        x: a.x + dx * t,
        y: a.y + dy * t,
        ...(atEnd && b.corner ? { corner: true } : {}),
      };
      if (drawing) {
        current.push(pt);
      }
      if (remaining <= 1e-6) {
        if (drawing) {
          if (current.length >= 2) dashes.push(current);
          current = [];
          drawing = false;
          remaining = stepGap;
        } else {
          drawing = true;
          remaining = stepDash;
          current = [pt];
        }
      }
    }
  }
  if (drawing && current.length >= 2) dashes.push(current);
  return dashes;
}

function ellipsePoints(
  center: Point,
  rx: number,
  ry: number,
  startRad: number,
  endRad: number,
  steps: number,
): PenPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = startRad + ((endRad - startRad) * i) / steps;
    return {
      x: center.x + Math.cos(angle) * rx,
      y: center.y + Math.sin(angle) * ry,
    };
  });
}

function exactArrowhead(tip: Point, angle: number, size: number): PenLine {
  const wing = (offset: number): Point => {
    const direction = angle + Math.PI + offset;
    const length = size * 0.38;
    return { x: tip.x + Math.cos(direction) * length, y: tip.y + Math.sin(direction) * length };
  };
  return { points: [wing(0.45), { ...tip, corner: true }, wing(-0.45)] };
}

function normalizeSketchText(raw: string): string {
  const trimmed = raw.trim();
  const unwrapped =
    trimmed.length >= 2 &&
    trimmed.startsWith('$') &&
    trimmed.endsWith('$') &&
    trimmed.indexOf('$', 1) === trimmed.length - 1
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  return unwrapped
    .replaceAll('^{\\circ}', '°')
    .replaceAll('^\\circ', '°')
    .replace(/\\([A-Za-z]+)(?![A-Za-z])/g, (match, name: string) =>
      Object.hasOwn(SKETCH_LATEX_SYMBOLS, name) ? SKETCH_LATEX_SYMBOLS[name]! : match,
    );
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

function mapX(x: number, ctx: SketchCanvas): number {
  return ctx.offsetX + x * ctx.scaleX;
}

function mapY(y: number, ctx: SketchCanvas): number {
  return ctx.offsetY + y * ctx.scaleY;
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
