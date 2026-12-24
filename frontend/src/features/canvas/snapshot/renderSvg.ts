/**
 * Renders a whole scene as an SVG for an HTML page, to be read without InnKI. Ink keeps its shape, and
 * typed content is shown as its source text. The markup is a string, so everything that comes from the
 * document is escaped.
 */
import { blockSource } from '@/features/blocks';
import { assertNever } from '@/shared/lib/assert';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import { parseColorToken } from '@/shared/lib/inkColor';
import { inkOnWhite } from '../engine/palette';
import {
  annotationLines,
  annotationLineWidth,
  NOTE_FONT_SIZE,
  NOTE_LINE_HEIGHT,
  NOTE_MAX_WIDTH,
  notePosition,
} from '../model/annotation';
import { occupiedAreas, sceneElements } from '../model/elements';
import { inflateRect, rectUnion } from '../model/geometry';
import { strokeOutline } from '../model/stroke';
import type {
  AnnotationElement,
  BlockElement,
  CanvasElement,
  ImageElement,
  PdfPageElement,
  Point,
  SceneData,
  InkColor,
  StrokeElement,
} from '../model/types';
import { TEXT_LINE_HEIGHT } from '../text/textMarkup';

const MARGIN = 24;
const FRAME_COLOR = '#c9c5bb';
const LABEL_COLOR = '#65625a';

/** The address of the picture that an element shows, or null when there is none to show. */
export type ImageAddress = (element: ImageElement | PdfPageElement) => string | null;

/** Null for an empty scene. */
export function renderSvg(scene: SceneData, imageAddress: ImageAddress): string | null {
  const elements = sceneElements(scene);
  const content = rectUnion(elements.flatMap(occupiedAreas));
  if (!content) return null;

  const { x, y, width, height } = inflateRect(content, MARGIN);
  // As on the canvas, ink lies on top of everything else and a highlighter below the ink.
  const layers = [isBackdrop, isTyped, isHighlighter, isInk].flatMap((belongs) =>
    elements.filter(belongs).map((element) => paint(element, imageAddress)),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${numbers(x, y, width, height)}" width="${round(width)}">
${layers.join('\n')}
</svg>`;
}

const isBackdrop = ({ type }: CanvasElement) => type === 'pdf-page' || type === 'image';
const isTyped = ({ type }: CanvasElement) => type === 'block' || type === 'text';
const isHighlighter = (element: CanvasElement) =>
  element.type === 'stroke' && element.tool === 'highlighter';
const isInk = (element: CanvasElement) =>
  (element.type === 'stroke' && element.tool === 'pen') || element.type === 'annotation';

function paint(element: CanvasElement, imageAddress: ImageAddress): string {
  return `<g transform="translate(${numbers(element.x, element.y)})">${shapes(element, imageAddress)}</g>`;
}

function shapes(element: CanvasElement, imageAddress: ImageAddress): string {
  const { width, height } = element;
  switch (element.type) {
    case 'stroke':
      return paintStroke(element);
    case 'annotation':
      return paintAnnotation(element);
    case 'text': {
      const { fontSize, color, text } = element;
      const style = `font-size:${round(fontSize)}px;line-height:${TEXT_LINE_HEIGHT};color:${cssColor(color)}`;
      return html({ x: 0, y: 0 }, width, height, style, escapeHtml(text));
    }
    case 'block':
      return paintBlock(element);
    case 'image':
    case 'pdf-page':
      return paintPicture(element, imageAddress(element));
    default:
      return assertNever(element);
  }
}

function paintStroke(stroke: StrokeElement): string {
  const [first, ...rest] = strokeOutline(stroke.points, stroke);
  if (!first) return '';
  const path = `M${numbers(first.x, first.y)}L${rest.map(({ x, y }) => numbers(x, y)).join(' ')}Z`;
  return `<path d="${path}" fill="${cssColor(stroke.color)}"/>`;
}

function paintAnnotation(annotation: AnnotationElement): string {
  const { width, height, style, note } = annotation;
  const scale = annotation.scale ?? 1;
  const color = cssColor(annotation.color);
  const lineWidth = round(annotationLineWidth(annotation));
  const lines = annotationLines(annotation).map(
    (line) =>
      `<polyline points="${line.map(({ x, y }) => numbers(x, y)).join(' ')}" fill="none" stroke="${color}" stroke-width="${lineWidth}"/>`,
  );
  if (style === 'highlight') {
    const size = `width="${round(width)}" height="${round(height)}"`;
    lines.push(`<rect ${size} fill="${color}" fill-opacity="0.3"/>`);
  }
  if (note) {
    const [fontSize, lineHeight] = [NOTE_FONT_SIZE * scale, NOTE_LINE_HEIGHT * scale];
    const text = `font-size:${round(fontSize)}px;line-height:${round(lineHeight)}px;color:${color}`;
    const at = notePosition(annotation);
    lines.push(html(at, NOTE_MAX_WIDTH * scale, lineHeight, text, escapeHtml(note)));
  }
  return lines.join('');
}

function paintBlock({ data, width, height, scale }: BlockElement): string {
  const title = data.title ? `<b>${escapeHtml(data.title)}</b>\n` : '';
  const style = `font-size:${round(14 * (scale ?? 1))}px;line-height:1.45`;
  return (
    frame(width, height) +
    html({ x: 0, y: 0 }, width, height, style, title + escapeHtml(blockSource(data)))
  );
}

function paintPicture(element: ImageElement | PdfPageElement, address: string | null): string {
  const { width, height } = element;
  if (address !== null) {
    const size = `width="${round(width)}" height="${round(height)}"`;
    return `<image href="${escapeHtml(address)}" ${size}/>${frame(width, height)}`;
  }
  const label =
    element.type === 'pdf-page' ? `Page ${element.pageNumber}, see the original PDF` : 'Picture';
  return `${frame(width, height)}<text x="8" y="20" fill="${LABEL_COLOR}" font-size="14">${label}</text>`;
}

function frame(width: number, height: number): string {
  return `<rect width="${round(width)}" height="${round(height)}" fill="none" stroke="${FRAME_COLOR}"/>`;
}

/** Text that wraps, which SVG cannot do by itself. The source of a formula can need more room. */
function html(at: Point, width: number, height: number, style: string, markup: string): string {
  const box = `x="${round(at.x)}" y="${round(at.y)}" width="${round(width)}" height="${round(height)}"`;
  return `<foreignObject ${box} style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="typed" style="${escapeHtml(style)}">${markup}</div></foreignObject>`;
}

/** Pasted elements can have any text as their color, which must not become other styles. */
function cssColor(color: InkColor): string {
  return inkOnWhite(color.startsWith('ink.') ? color : (parseColorToken(color) ?? 'ink.default'));
}

function numbers(...values: number[]): string {
  return values.map(round).join(' ');
}

/** A tenth of a pixel is finer than anyone can see and keeps the file small. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}
