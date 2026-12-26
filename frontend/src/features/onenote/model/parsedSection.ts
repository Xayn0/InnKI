import type { Rgb } from './color';

export interface ParsedSection {
  name: string;
  pages: ParsedPage[];

  skipped_pages: number;
}

export interface ParsedPage {
  title: string;
  strokes: ParsedStroke[];
  outlines: ParsedOutline[];
  images: ParsedImage[];

  skipped: { audio: number; video: number; attachments: number; images: number; other: number };
  truncated_strokes: boolean;
}

export interface ParsedStroke {
  points: number[];
  has_pressure: boolean;
  ignore_pressure: boolean;

  width: number;
  height: number;

  color: number | null;
  transparency: number | null;
  raster_operation: number | null;
  offset_x: number;
  offset_y: number;

  embedded: boolean;
}

export type ImageExtension = 'png' | 'jpg' | 'gif' | 'webp' | 'avif';

export interface ParsedImage {
  image_index: number;
  extension: ImageExtension;
  offset_x: number;
  offset_y: number;
  width: number | null;
  height: number | null;
  is_background: boolean;
}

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

  list_marker: string | null;
  runs: TextRun[];

  heading_level: number | null;
  font_size_pt: number | null;
}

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
