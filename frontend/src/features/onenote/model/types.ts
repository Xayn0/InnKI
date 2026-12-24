/**
 * Shared types for OneNote import: the wire format produced by the Rust WASM parser, plus progress
 * and summary types used by the importer and UI.
 */

export interface SkippedCounts {
  audio: number;
  video: number;
  attachments: number;
  images: number;
  other: number;
}

export interface ParsedStroke {
  /** Flat [x0, y0, p0, ...] in OneNote HIMETRIC units; p is 0..1 or -1 when absent. */
  points: number[];
  has_pressure: boolean;
  ignore_pressure: boolean;
  width: number;
  height: number;
  /** Win32 COLORREF (0x00BBGGRR). */
  color: number | null;
  transparency: number | null;
  pen_tip: number | null;
  raster_operation: number | null;
  /** Accumulated container offset in half-inches (48 CSS px at 96 DPI). */
  offset_x: number;
  offset_y: number;
  scaling_x: number | null;
  scaling_y: number | null;
  embedded: boolean;
}

export interface ParsedImage {
  image_index: number;
  extension: string;
  offset_x: number;
  offset_y: number;
  /** Dimensions in half-inches, when recorded by OneNote. */
  width: number | null;
  height: number | null;
  is_background: boolean;
  alt_text: string | null;
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  math?: boolean;
  color?: [number, number, number];
  font_size_pt?: number;
  link?: string;
}

export type OutlineBlock =
  | {
      kind: 'paragraph';
      indent: number;
      list_marker: string | null;
      runs: TextRun[];
      heading_level: number | null;
      font_size_pt: number | null;
    }
  | {
      kind: 'table';
      rows: string[][];
      col_widths: number[];
    }
  | {
      kind: 'image';
      image: ParsedImage;
    }
  | {
      kind: 'ink';
      strokes: ParsedStroke[];
    };

export interface ParsedOutline {
  offset_x: number;
  offset_y: number;
  max_width: number | null;
  blocks: OutlineBlock[];
}

export interface ParsedPage {
  title: string;
  level: number;
  strokes: ParsedStroke[];
  outlines: ParsedOutline[];
  images: ParsedImage[];
  skipped: SkippedCounts;
  truncated_strokes: boolean;
}

export interface ParsedSection {
  name: string;
  pages: ParsedPage[];
  warnings: string[];
  skipped_pages: number;
}

export interface ImportProgress {
  phase: 'loading' | 'unpacking' | 'parsing' | 'saving';
  message: string;
  done: number;
  total: number;
}

export interface ImportSummary {
  importedPages: number;
  createdFolders: number;
  /** First created document id, so the app can open it if only one or a few pages were imported. */
  firstDocumentId: string | null;
  /** Topmost created folder id, so the explorer can expand it. */
  rootFolderId: string | null;
  /** First few created folder ids (e.g. notebook + section) so imported drafts are visible at once. */
  expandedFolderIds: string[];
  skippedAudio: number;
  skippedVideo: number;
  skippedAttachments: number;
  skippedImages: number;
  skippedOther: number;
  skippedEncryptedSections: number;
  skippedDamagedSections: number;
  skippedDamagedPages: number;
  skippedTooLargePages: number;
  truncatedSections: number;
  truncatedPages: number;
  truncatedStrokesPages: number;
  cancelled: boolean;
}

export function emptySummary(): ImportSummary {
  return {
    importedPages: 0,
    createdFolders: 0,
    firstDocumentId: null,
    rootFolderId: null,
    expandedFolderIds: [],
    skippedAudio: 0,
    skippedVideo: 0,
    skippedAttachments: 0,
    skippedImages: 0,
    skippedOther: 0,
    skippedEncryptedSections: 0,
    skippedDamagedSections: 0,
    skippedDamagedPages: 0,
    skippedTooLargePages: 0,
    truncatedSections: 0,
    truncatedPages: 0,
    truncatedStrokesPages: 0,
    cancelled: false,
  };
}
