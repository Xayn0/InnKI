/**
 * What the parser makes of a section, as onenote-wasm/src/extract.rs writes it, with its names. It has left
 * out broken numbers and cut what is too much. Fields that the import has no use for are not listed.
 */
import type { Rgb } from './color';

export interface ParsedSection {
  name: string;
  pages: ParsedPage[];
  /** Pages that could not be read. */
  skipped_pages: number;
}

export interface ParsedPage {
  title: string;
  strokes: ParsedStroke[];
  outlines: ParsedOutline[];
  images: ParsedImage[];
  /** What was on the page and cannot be in a draft. */
  skipped: { audio: number; video: number; attachments: number; images: number; other: number };
  truncated_strokes: boolean;
}

/** Offsets are in half inches, as everywhere on a page. The rest is in hundredths of a millimeter. */
export interface ParsedStroke {
  /** [x, y, pressure, x, y, pressure, ...]. The pressure is from 0 to 1, or -1 if it is unknown. */
  points: number[];
  has_pressure: boolean;
  ignore_pressure: boolean;
  /** The size of the tip of the pen. */
  width: number;
  height: number;
  /** As Windows stores colors, see `decodeColorRef`. */
  color: number | null;
  transparency: number | null;
  raster_operation: number | null;
  offset_x: number;
  offset_y: number;
  /** Written into a line of text, so its place depends on the text. It has no offset then. */
  embedded: boolean;
}

export type ImageExtension = 'png' | 'jpg' | 'gif' | 'webp' | 'avif';

export interface ParsedImage {
  /** Which of the files that come with the section it is. */
  image_index: number;
  extension: ImageExtension;
  offset_x: number;
  offset_y: number;
  width: number | null;
  height: number | null;
  is_background: boolean;
}

/** A box of text, tables and pictures, one below the other. */
export interface ParsedOutline {
  offset_x: number;
  offset_y: number;
  max_width: number | null;
  blocks: OutlineBlock[];
}

export type OutlineBlock =
  | ParsedParagraph
  | { kind: 'table'; rows: string[][]; col_widths: number[] }
  | { kind: 'image'; image: ParsedImage }
  | { kind: 'ink'; strokes: ParsedStroke[] };

export interface ParsedParagraph {
  kind: 'paragraph';
  indent: number;
  /** "-", or "1." for every item of a numbered list. */
  list_marker: string | null;
  runs: TextRun[];
  /** 1 to 6. */
  heading_level: number | null;
  font_size_pt: number | null;
}

/** Text of one format. */
export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  math?: boolean;
  color?: Rgb;
  font_size_pt?: number;
  link?: string;
}
