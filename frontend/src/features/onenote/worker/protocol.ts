import type { ParsedSection } from '../model/parsedSection';
import type { SourceKind } from '../model/oneNoteHelpers';

export interface StartMessage {
  kind: SourceKind;
  fileName: string;
  bytes: ArrayBuffer;

  baseUrl: string;
}

export interface ImportProgress {
  message: string;
  done: number;
  total: number;
}

export interface SectionMessage {
  type: 'section';

  index: number;
  total: number;

  groups: string[];
  section: ParsedSection;

  images: ArrayBuffer[];
}

export type ReadingMessage =
  | { type: 'progress'; progress: ImportProgress }
  | { type: 'too-many-sections'; leftOut: number }
  | SectionMessage
  | { type: 'unreadable-section'; isEncrypted: boolean };

export type WorkerMessage = ReadingMessage | { type: 'done' } | { type: 'failed'; reason: string };
