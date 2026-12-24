/**
 * An outline of OneNote on the canvas. Plain text stays plain, formatted text and tables become Markdown
 * blocks, and all parts are placed one below the other, as they were there.
 */
import {
  rectBottom,
  rectUnion,
  type BlockElement,
  type CanvasElement,
  type Point,
  type Size,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import { clamp } from '@/shared/lib/clamp';
import { mapPicture, type StoredPictures } from './mapPicture';
import { mapPlainText } from './mapPlainText';
import { mapStroke } from './mapStroke';
import { isFormatted, paragraphsToMarkdown, tableToMarkdown } from './markdown';
import { moveTo } from './moveTo';
import { newElement } from './newElement';
import type { OutlineBlock, ParsedOutline, ParsedParagraph } from './parsedSection';
import { HALF_INCH, round } from './units';

/** Between the parts of an outline. */
const GAP = 12;
const WIDTHS = { min: 220, usual: 440, max: 760 };

/** How large a Markdown block has to be if it should be about that wide. */
export type MeasureMarkdown = (markdown: string, width: number) => Promise<Size>;

/** Paragraphs in a row belong together. */
type OutlinePart =
  { kind: 'text'; paragraphs: ParsedParagraph[] } | Exclude<OutlineBlock, ParsedParagraph>;

/** The free place for the next part. */
interface Place extends Point {
  width: number;
}

export async function mapOutline(
  { offset_x, offset_y, max_width, blocks }: ParsedOutline,
  pictures: StoredPictures,
  measure: MeasureMarkdown,
): Promise<CanvasElement[]> {
  const elements: CanvasElement[] = [];
  let place: Place = {
    x: offset_x * HALF_INCH,
    y: offset_y * HALF_INCH,
    width: max_width === null ? WIDTHS.usual : widthOnCanvas(max_width),
  };
  for (const part of joinParagraphs(blocks)) {
    const added = await mapPart(part, place, pictures, measure);
    const bounds = rectUnion(added);
    if (!bounds) continue;
    elements.push(...added);
    place = { ...place, y: Math.max(place.y, rectBottom(bounds)) + GAP };
  }
  return elements;
}

function joinParagraphs(blocks: readonly OutlineBlock[]): OutlinePart[] {
  const parts: OutlinePart[] = [];
  for (const block of blocks) {
    const last = parts.at(-1);
    if (block.kind !== 'paragraph') parts.push(block);
    else if (last?.kind === 'text') last.paragraphs.push(block);
    else parts.push({ kind: 'text', paragraphs: [block] });
  }
  return parts;
}

async function mapPart(
  part: OutlinePart,
  place: Place,
  pictures: StoredPictures,
  measure: MeasureMarkdown,
): Promise<CanvasElement[]> {
  switch (part.kind) {
    case 'text':
      return isPlain(part.paragraphs)
        ? mapPlainText(part.paragraphs, place, place.width)
        : mapMarkdown(paragraphsToMarkdown(part.paragraphs), place, measure);
    case 'table': {
      const columns = part.col_widths.reduce((sum, width) => sum + width, 0);
      const width = columns > 0 ? widthOnCanvas(columns) : place.width;
      return mapMarkdown(tableToMarkdown(part.rows), { ...place, width }, measure);
    }
    case 'image': {
      const picture = mapPicture(part.image, pictures, place);
      return picture ? [picture] : [];
    }
    case 'ink': {
      const strokes = part.strokes.map(mapStroke);
      return part.strokes.some(({ embedded }) => embedded) ? moveTo(strokes, place) : strokes;
    }
    default:
      return assertNever(part);
  }
}

function widthOnCanvas(halfInches: number): number {
  return clamp(halfInches * HALF_INCH, WIDTHS.min, WIDTHS.max);
}

/** Text on the canvas has one color and no other format. */
function isPlain(paragraphs: readonly ParsedParagraph[]): boolean {
  const runs = paragraphs.flatMap((paragraph) => paragraph.runs);
  const colors = new Set(runs.map(({ color }) => String(color)));
  const isStructured = paragraphs.some(
    ({ indent, list_marker, heading_level }) =>
      indent > 0 || list_marker !== null || heading_level !== null,
  );
  return colors.size <= 1 && !isStructured && !runs.some(isFormatted);
}

async function mapMarkdown(
  markdown: string,
  place: Place,
  measure: MeasureMarkdown,
): Promise<BlockElement[]> {
  if (!markdown) return [];
  const { width, height } = await measure(markdown, place.width);
  return [
    {
      ...newElement(),
      type: 'block',
      x: round(place.x),
      y: round(place.y),
      width: round(width),
      height: round(height),
      data: { kind: 'markdown', markdown },
    },
  ];
}
