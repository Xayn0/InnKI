/** Message protocol between the main thread and the lazy OneNote Web Worker. */
import type { ParsedSection } from '../model/types';

export type SourceKind = 'one' | 'onepkg' | 'zip';

export interface WorkerStartMessage {
  type: 'start';
  baseUrl: string;
  fileName: string;
  kind: SourceKind;
  bytes: ArrayBuffer;
}

export interface WorkerSectionPayload {
  type: 'section';
  index: number;
  total: number;
  groups: string[];
  section: ParsedSection;
  images: ArrayBuffer[];
}

export interface WorkerSectionError {
  type: 'section-error';
  index: number;
  total: number;
  sectionName: string;
  reason: 'encrypted' | 'not-a-section' | 'corrupt';
  detail: string;
}

export type WorkerOutboundMessage =
  | {
      type: 'progress';
      phase: 'loading' | 'unpacking' | 'parsing';
      message: string;
      done: number;
      total: number;
    }
  | { type: 'plan'; totalSections: number; truncatedSections: number }
  | WorkerSectionPayload
  | WorkerSectionError
  | { type: 'done' }
  | { type: 'fatal'; message: string };
