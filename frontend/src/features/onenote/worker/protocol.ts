/** What the app and the worker that reads OneNote files tell each other. */
import type { ParsedSection } from '../model/parsedSection';
import type { SourceKind } from '../model/sourceKind';

/** The only message to the worker. It reads one file and is not used again. */
export interface StartMessage {
  kind: SourceKind;
  fileName: string;
  bytes: ArrayBuffer;
  /** Where the app is, and with it the parser. */
  baseUrl: string;
}

export interface ImportProgress {
  message: string;
  done: number;
  total: number;
}

export interface SectionMessage {
  type: 'section';
  /** Its place in the notebook, from 0, and how many there are. */
  index: number;
  total: number;
  /** The names of the section groups around it, from the outside in. */
  groups: string[];
  section: ParsedSection;
  /** The files of its pictures. `image_index` points to them. */
  images: ArrayBuffer[];
}

/** News from the worker while it reads. Sections come in the order of the notebook. */
export type ReadingMessage =
  | { type: 'progress'; progress: ImportProgress }
  /** There are more sections than one import may have. */
  | { type: 'too-many-sections'; leftOut: number }
  | SectionMessage
  | { type: 'unreadable-section'; isEncrypted: boolean };

/** The last message says how it ended. */
export type WorkerMessage = ReadingMessage | { type: 'done' } | { type: 'failed'; reason: string };
