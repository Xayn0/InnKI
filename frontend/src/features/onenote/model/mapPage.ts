/**
 * Pure mapping from a parsed OneNote page into an InnKI `SceneData`.
 *
 * Keeps ink, typed text, Markdown tables, and pictures aligned in one 2D coordinate space, scales
 * handwriting to a comfortable height on InnKI's 24 px paper at 100% zoom, and shifts content so
 * nothing lands at negative coordinates (respecting InnKI's fixed (0, 0) paper corner).
 */
import { nanoid } from 'nanoid';
import {
  createEmptyScene,
  type BlockElement,
  type CanvasElement,
  type ImageElement,
  type Point,
  type SceneData,
  type Size,
  type StrokeElement,
  type TextElement,
} from '@/features/canvas/model/types';
import { readScene } from '@/features/canvas';
import { decodeColorRef, isHighlighterStroke, mapHighlighterColor, mapPenColor } from './color';
import { ONENOTE_LIMITS } from './limits';
import type {
  OutlineBlock,
  ParsedImage,
  ParsedOutline,
  ParsedPage,
  ParsedStroke,
  TextRun,
} from './types';

/** OneNote stores ink in HIMETRIC (0.01 mm). At 96 DPI: 96 / 2540 CSS px per HIMETRIC. */
export const HIMETRIC_TO_PX = 96 / 2540;
/** OneNote stores container offsets and sizes in half-inches (48 CSS px at 96 DPI). */
export const HALF_INCH_TO_PX = 48;
/**
 * Uniform visual scale applied to imported OneNote coordinates so typical OneNote handwriting
 * lands at a comfortable height relative to InnKI's 24 px dot/line grid at 100% zoom.
 */
export const ONENOTE_WORLD_SCALE = 1.15;
/** Margin from InnKI's fixed (0, 0) paper corner (matches exampleDraft.ts). */
export const PAGE_MARGIN = 48;

const MIN_PEN_SIZE = 1.8;
const MAX_PEN_SIZE = 28;
const MIN_HIGHLIGHTER_SIZE = 10;
const MAX_HIGHLIGHTER_SIZE = 44;
const DEFAULT_OUTLINE_WIDTH = 440;
const MIN_OUTLINE_WIDTH = 220;
const MAX_OUTLINE_WIDTH = 760;
const DEFAULT_IMAGE_WIDTH = 360;
const DEFAULT_IMAGE_HEIGHT = 240;
const TEXT_LINE_HEIGHT = 1.4;
const PT_TO_PX = 96 / 72;

export interface ResolvedImageAsset {
  assetId: string;
  /** Natural pixel dimensions when decoded from the image file. */
  naturalSize?: Size;
}

export interface MapPageOptions {
  /** Scale multiplier on top of 96-DPI CSS pixels. Defaults to `ONENOTE_WORLD_SCALE`. */
  scale?: number;
  /** Optional deterministic id generator for unit tests. */
  makeId?: () => string;
  /** Timestamp for created elements. */
  now?: number;
  /** Optional exact measurement for Markdown blocks (supplied on main thread via `sizeBlock`). */
  measureBlock?: (markdown: string, width: number) => Size | null;
}

export interface MappedPage {
  scene: SceneData;
  truncatedElements: boolean;
}

/** Converts one parsed OneNote page into a validated InnKI `SceneData`. */
export function mapPageToScene(
  page: ParsedPage,
  assetsByImageIndex: ReadonlyMap<number, ResolvedImageAsset>,
  options: MapPageOptions = {},
): MappedPage {
  const scale = options.scale ?? ONENOTE_WORLD_SCALE;
  const makeId = options.makeId ?? nanoid;
  const now = options.now ?? Date.now();

  const backgroundImages: ImageElement[] = [];
  const foregroundImages: ImageElement[] = [];
  const contentElements: Array<TextElement | BlockElement> = [];
  const highlighters: StrokeElement[] = [];
  const penStrokes: StrokeElement[] = [];

  for (const img of page.images) {
    const el = mapImageElement(img, assetsByImageIndex, scale, makeId, now);
    if (!el) continue;
    if (img.is_background) backgroundImages.push(el);
    else foregroundImages.push(el);
  }

  for (const stroke of page.strokes) {
    const el = mapStrokeElement(stroke, scale, makeId, now);
    if (!el) continue;
    if (el.tool === 'highlighter') highlighters.push(el);
    else penStrokes.push(el);
  }

  for (const outline of page.outlines) {
    mapOutline(
      outline,
      assetsByImageIndex,
      scale,
      makeId,
      now,
      options.measureBlock,
      foregroundImages,
      contentElements,
      highlighters,
      penStrokes,
    );
  }

  const ordered: CanvasElement[] = [
    ...backgroundImages,
    ...foregroundImages,
    ...contentElements,
    ...highlighters,
    ...penStrokes,
  ];

  const truncatedElements = ordered.length > ONENOTE_LIMITS.maxElementsPerPage;
  const capped = truncatedElements ? ordered.slice(0, ONENOTE_LIMITS.maxElementsPerPage) : ordered;

  const shifted = shiftOntoPaper(capped);

  const scene: SceneData = createEmptyScene('dots');
  for (const element of shifted) {
    scene.elements[element.id] = element;
    scene.order.push(element.id);
  }

  return {
    scene: readScene(scene),
    truncatedElements,
  };
}

function mapStrokeElement(
  stroke: ParsedStroke,
  scale: number,
  makeId: () => string,
  now: number,
): StrokeElement | null {
  if (stroke.points.length < 3 || stroke.points.length % 3 !== 0) return null;

  const highlighter = isHighlighterStroke(stroke);
  const rgb = stroke.color !== null ? decodeColorRef(stroke.color) : null;
  const color = highlighter ? mapHighlighterColor(rgb, stroke.transparency) : mapPenColor(rgb);

  const rawWidthHimetric = Math.max(stroke.width, stroke.height, 0);
  const rawPx = rawWidthHimetric * HIMETRIC_TO_PX * scale;
  const size = highlighter
    ? round(clamp(rawPx > 0 ? rawPx : 18, MIN_HIGHLIGHTER_SIZE, MAX_HIGHLIGHTER_SIZE))
    : round(
        clamp(
          // perfect-freehand's thinning makes thin OneNote strokes (w=35..50) slightly narrower
          // visually than OneNote's renderer; a modest boost matches InnKI's pen weights.
          rawPx > 0 ? rawPx * 1.25 : 2.5,
          MIN_PEN_SIZE,
          MAX_PEN_SIZE,
        ),
      );

  const offsetX = stroke.offset_x * HALF_INCH_TO_PX * scale;
  const offsetY = stroke.offset_y * HALF_INCH_TO_PX * scale;
  const pointScale = HIMETRIC_TO_PX * scale;

  const worldPoints: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i + 2 < stroke.points.length; i += 3) {
    const wx = stroke.points[i]! * pointScale + offsetX;
    const wy = stroke.points[i + 1]! * pointScale + offsetY;
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
    const rawP = stroke.points[i + 2]!;
    const p = rawP >= 0 && rawP <= 1 ? rawP : 0.5;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    worldPoints.push(wx, wy, p);
  }

  if (worldPoints.length === 0) return null;

  const x = round(minX - size / 2);
  const y = round(minY - size / 2);
  const relative: number[] = new Array<number>(worldPoints.length);
  for (let i = 0; i < worldPoints.length; i += 3) {
    relative[i] = round(worldPoints[i]! - x);
    relative[i + 1] = round(worldPoints[i + 1]! - y);
    relative[i + 2] = round(worldPoints[i + 2]!);
  }

  return {
    id: makeId(),
    type: 'stroke',
    author: 'user',
    createdAt: now,
    x,
    y,
    width: round(Math.max(maxX - minX + size, size)),
    height: round(Math.max(maxY - minY + size, size)),
    tool: highlighter ? 'highlighter' : 'pen',
    color,
    size,
    points: relative,
    simulatePressure: highlighter ? false : stroke.ignore_pressure || !stroke.has_pressure,
  };
}

function mapImageElement(
  img: ParsedImage,
  assetsByImageIndex: ReadonlyMap<number, ResolvedImageAsset>,
  scale: number,
  makeId: () => string,
  now: number,
  overridePos?: Point,
): ImageElement | null {
  const resolved = assetsByImageIndex.get(img.image_index);
  if (!resolved) return null;

  const x = overridePos ? overridePos.x : img.offset_x * HALF_INCH_TO_PX * scale;
  const y = overridePos ? overridePos.y : img.offset_y * HALF_INCH_TO_PX * scale;
  const { width, height } = computeImageSize(img, resolved.naturalSize, scale);

  return {
    id: makeId(),
    type: 'image',
    author: 'user',
    createdAt: now,
    x: round(x),
    y: round(y),
    width: round(width),
    height: round(height),
    assetId: resolved.assetId,
  };
}

function computeImageSize(img: ParsedImage, natural: Size | undefined, scale: number): Size {
  const declaredW = img.width !== null ? img.width * HALF_INCH_TO_PX * scale : null;
  const declaredH = img.height !== null ? img.height * HALF_INCH_TO_PX * scale : null;

  if (declaredW && declaredH) return { width: declaredW, height: declaredH };
  if (declaredW && natural && natural.width > 0) {
    return { width: declaredW, height: (declaredW * natural.height) / natural.width };
  }
  if (declaredH && natural && natural.height > 0) {
    return { width: (declaredH * natural.width) / natural.height, height: declaredH };
  }
  if (natural && natural.width > 0 && natural.height > 0) {
    const maxW = 720 * scale;
    const factor = natural.width > maxW ? maxW / natural.width : 1;
    return { width: natural.width * factor, height: natural.height * factor };
  }
  return {
    width: declaredW ?? DEFAULT_IMAGE_WIDTH,
    height: declaredH ?? DEFAULT_IMAGE_HEIGHT,
  };
}

function mapOutline(
  outline: ParsedOutline,
  assetsByImageIndex: ReadonlyMap<number, ResolvedImageAsset>,
  scale: number,
  makeId: () => string,
  now: number,
  measureBlock: MapPageOptions['measureBlock'],
  imagesOut: ImageElement[],
  contentOut: Array<TextElement | BlockElement>,
  highlightersOut: StrokeElement[],
  penOut: StrokeElement[],
): void {
  const baseX = outline.offset_x * HALF_INCH_TO_PX * scale;
  let cursorY = outline.offset_y * HALF_INCH_TO_PX * scale;
  const outlineWidth = round(
    clamp(
      outline.max_width ? outline.max_width * HALF_INCH_TO_PX * scale : DEFAULT_OUTLINE_WIDTH,
      MIN_OUTLINE_WIDTH,
      MAX_OUTLINE_WIDTH,
    ),
  );

  let pendingParagraphs: Array<Extract<OutlineBlock, { kind: 'paragraph' }>> = [];

  const flushParagraphs = () => {
    if (pendingParagraphs.length === 0) return;
    const group = pendingParagraphs;
    pendingParagraphs = [];

    if (isPlainTextGroup(group)) {
      const text = group
        .map((p) => p.runs.map((r) => r.text).join(''))
        .join('\n')
        .trim();
      if (!text) return;
      const firstRun = group[0]?.runs[0];
      const pt = firstRun?.font_size_pt ?? group[0]?.font_size_pt ?? 11;
      const fontSize = round(clamp(pt * PT_TO_PX * scale, 14, 32));
      const color = mapPenColor(
        firstRun?.color
          ? { r: firstRun.color[0], g: firstRun.color[1], b: firstRun.color[2] }
          : null,
      );
      const size = estimateTextSize(text, fontSize, outlineWidth);
      contentOut.push({
        id: makeId(),
        type: 'text',
        author: 'user',
        createdAt: now,
        x: round(baseX),
        y: round(cursorY),
        width: round(size.width),
        height: round(size.height),
        text,
        fontSize,
        color,
      });
      cursorY += size.height + 10;
      return;
    }

    const markdown = paragraphsToMarkdown(group);
    if (!markdown) return;
    const measured =
      measureBlock?.(markdown, outlineWidth) ?? estimateMarkdownSize(markdown, outlineWidth);
    contentOut.push({
      id: makeId(),
      type: 'block',
      author: 'user',
      createdAt: now,
      x: round(baseX),
      y: round(cursorY),
      width: round(measured.width),
      height: round(measured.height),
      data: { kind: 'markdown', markdown },
    });
    cursorY += measured.height + 12;
  };

  for (const block of outline.blocks) {
    if (block.kind === 'paragraph') {
      pendingParagraphs.push(block);
      continue;
    }
    flushParagraphs();

    if (block.kind === 'table') {
      const markdown = tableToMarkdown(block.rows);
      if (!markdown) continue;
      const tableWidth = round(
        clamp(
          block.col_widths.length > 0
            ? block.col_widths.reduce((sum, w) => sum + w * HALF_INCH_TO_PX * scale, 0)
            : outlineWidth,
          MIN_OUTLINE_WIDTH,
          MAX_OUTLINE_WIDTH,
        ),
      );
      const measured =
        measureBlock?.(markdown, tableWidth) ?? estimateTableSize(block.rows, tableWidth);
      contentOut.push({
        id: makeId(),
        type: 'block',
        author: 'user',
        createdAt: now,
        x: round(baseX),
        y: round(cursorY),
        width: round(measured.width),
        height: round(measured.height),
        data: { kind: 'markdown', markdown },
      });
      cursorY += measured.height + 14;
    } else if (block.kind === 'image') {
      const el = mapImageElement(block.image, assetsByImageIndex, scale, makeId, now, {
        x: baseX,
        y: cursorY,
      });
      if (el) {
        imagesOut.push(el);
        cursorY += el.height + 12;
      }
    } else if (block.kind === 'ink') {
      const mapped = block.strokes
        .map((stroke) => mapStrokeElement(stroke, scale, makeId, now))
        .filter((el): el is StrokeElement => el !== null);
      if (mapped.length === 0) continue;
      const isEmbeddedBlock = block.strokes[0]?.embedded === true;
      let positioned = mapped;
      if (isEmbeddedBlock) {
        // Inline ink inside a text outline has local coordinates in OneNote; align its top-left
        // with the outline flow cursor so it stays where it belongs relative to text and images.
        let minX = Infinity;
        let minY = Infinity;
        for (const s of mapped) {
          if (s.x < minX) minX = s.x;
          if (s.y < minY) minY = s.y;
        }
        const dx = baseX - minX;
        const dy = cursorY - minY;
        positioned = mapped.map((s) => ({ ...s, x: round(s.x + dx), y: round(s.y + dy) }));
      }
      let maxStrokeBottom = cursorY;
      for (const el of positioned) {
        if (el.tool === 'highlighter') highlightersOut.push(el);
        else penOut.push(el);
        maxStrokeBottom = Math.max(maxStrokeBottom, el.y + el.height);
      }
      cursorY = Math.max(cursorY, maxStrokeBottom + 10);
    }
  }

  flushParagraphs();
}

function isPlainTextGroup(
  paragraphs: ReadonlyArray<Extract<OutlineBlock, { kind: 'paragraph' }>>,
): boolean {
  let seenColor: string | null = null;
  for (const p of paragraphs) {
    if (p.indent > 0 || p.list_marker !== null || p.heading_level !== null) return false;
    for (const run of p.runs) {
      if (run.bold || run.italic || run.strikethrough || run.link || run.math) return false;
      const colorKey = run.color ? run.color.join(',') : 'default';
      if (seenColor !== null && seenColor !== colorKey) return false;
      seenColor = colorKey;
    }
  }
  return true;
}

export function paragraphsToMarkdown(
  paragraphs: ReadonlyArray<Extract<OutlineBlock, { kind: 'paragraph' }>>,
): string {
  const lines: string[] = [];
  for (const p of paragraphs) {
    const content = p.runs.map(formatRunMarkdown).join('').trim();
    if (!content) continue;
    if (p.heading_level) {
      const hashes = '#'.repeat(Math.min(6, Math.max(1, p.heading_level)));
      lines.push(`${hashes} ${content}`);
    } else if (p.list_marker) {
      const indent = '  '.repeat(Math.min(6, p.indent));
      lines.push(`${indent}${p.list_marker} ${content}`);
    } else {
      lines.push(content);
    }
  }
  return lines.join('\n\n');
}

function formatRunMarkdown(run: TextRun): string {
  let out = run.text;
  if (run.math) {
    const trimmed = out.trim();
    if (trimmed) return `$${trimmed}$`;
  }
  if (run.bold && run.italic) out = `***${out}***`;
  else if (run.bold) out = `**${out}**`;
  else if (run.italic) out = `*${out}*`;
  if (run.strikethrough) out = `~~${out}~~`;
  if (run.link && isSafeLinkUrl(run.link)) {
    out = `[${out}](${run.link})`;
  }
  return out;
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:')
  );
}

/** Formats a OneNote table as a valid GFM Markdown table. */
export function tableToMarkdown(rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length), 0);
  if (colCount === 0) return '';

  const formatRow = (row: readonly string[]) => {
    const cells = Array.from({ length: colCount }, (_, i) => escapeTableCell(row[i] ?? ''));
    return `| ${cells.join(' | ')} |`;
  };

  const [header, ...body] = rows;
  const separator = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const lines = [formatRow(header ?? []), separator, ...body.map(formatRow)];
  return lines.join('\n');
}

function escapeTableCell(raw: string): string {
  return raw.replaceAll('\n', ' ').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
}

/**
 * Shifts all elements together so the top-left of page content starts at `(PAGE_MARGIN, PAGE_MARGIN)`.
 * Guarantees zero negative coordinates (required by InnKI's fixed (0, 0) paper corner) while
 * keeping relative positions between ink, pictures, text, and tables intact.
 */
function shiftOntoPaper(elements: CanvasElement[]): CanvasElement[] {
  if (elements.length === 0) return elements;
  let minX = Infinity;
  let minY = Infinity;
  for (const el of elements) {
    if (el.x < minX) minX = el.x;
    if (el.y < minY) minY = el.y;
  }
  const dx = PAGE_MARGIN - minX;
  const dy = PAGE_MARGIN - minY;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return elements;

  return elements.map((el) => ({
    ...el,
    x: round(el.x + dx),
    y: round(el.y + dy),
  }));
}

function estimateTextSize(text: string, fontSize: number, maxWidth: number): Size {
  const lines = text.split('\n');
  const charW = fontSize * 0.56;
  let wrappedLines = 0;
  let longest = 0;
  for (const line of lines) {
    const lineW = line.length * charW;
    longest = Math.max(longest, lineW);
    wrappedLines += Math.max(1, Math.ceil(lineW / maxWidth));
  }
  return {
    width: Math.min(maxWidth, Math.max(60, longest + 12)),
    height: Math.max(fontSize * TEXT_LINE_HEIGHT, wrappedLines * fontSize * TEXT_LINE_HEIGHT + 4),
  };
}

function estimateMarkdownSize(markdown: string, width: number): Size {
  const paragraphs = markdown.split(/\n{2,}/);
  let totalLines = 0;
  for (const p of paragraphs) {
    totalLines += Math.max(1, Math.ceil((p.length * 8.5) / Math.max(120, width - 24)));
  }
  const height = Math.max(40, totalLines * 24 + (paragraphs.length - 1) * 10 + 16);
  return { width, height };
}

function estimateTableSize(rows: readonly (readonly string[])[], width: number): Size {
  const height = Math.max(64, rows.length * 34 + 28);
  return { width, height };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
