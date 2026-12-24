/** What the parser returns, for the tests of the import. */
import type { ParsedImage, ParsedPage, ParsedParagraph, ParsedStroke } from './model/parsedSection';

export function parsedPage(parts: Partial<ParsedPage> = {}): ParsedPage {
  return {
    title: 'Lecture 1',
    strokes: [],
    outlines: [],
    images: [],
    skipped: { audio: 0, video: 0, attachments: 0, images: 0, other: 0 },
    truncated_strokes: false,
    ...parts,
  };
}

/** Black ink with real pressure. */
export function parsedStroke(parts: Partial<ParsedStroke> = {}): ParsedStroke {
  return {
    points: [0, 0, 0.4, 254, 127, 0.8],
    has_pressure: true,
    ignore_pressure: false,
    width: 70,
    height: 70,
    color: 0x00101010,
    transparency: null,
    raster_operation: 0,
    offset_x: 0,
    offset_y: 0,
    embedded: false,
    ...parts,
  };
}

export function parsedImage(parts: Partial<ParsedImage> = {}): ParsedImage {
  return {
    image_index: 0,
    extension: 'png',
    offset_x: 0,
    offset_y: 0,
    width: null,
    height: null,
    is_background: false,
    ...parts,
  };
}

export function parsedParagraph(
  text: string,
  parts: Partial<ParsedParagraph> = {},
): ParsedParagraph {
  return {
    kind: 'paragraph',
    indent: 0,
    list_marker: null,
    runs: [{ text }],
    heading_level: null,
    font_size_pt: null,
    ...parts,
  };
}
