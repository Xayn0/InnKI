/**
 * Imports a OneNote file: sections become folders, and pages become drafts in the same order. What cannot
 * be imported is counted, and the rest is imported anyway.
 */
import type { Repositories } from '@/services/persistence';
import { assertNever } from '@/shared/lib/assert';
import { claimName } from '@/shared/lib/claimName';
import { ONENOTE_LIMITS } from '../model/limits';
import { sourceKindOf, type SourceKind } from '../model/sourceKind';
import { emptySummary, type ImportSummary } from '../model/summary';
import type { ImportProgress, SectionMessage } from '../worker/protocol';
import { readInWorker } from '../worker/readInWorker';
import { ImportFolders } from './ImportFolders';
import { importPage } from './importPage';

/** `message` is written for users and can be shown as is. */
export class OneNoteImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OneNoteImportError';
  }
}

export interface ImportOptions {
  /** The folder that everything goes into. Null for the top level. */
  parentFolderId: string | null;
  signal: AbortSignal;
  onProgress: (progress: ImportProgress) => void;
}

/** What the parts of an import share. */
interface RunningImport extends ImportOptions {
  file: File;
  repositories: Repositories;
  folders: ImportFolders;
  summary: ImportSummary;
}

/** Throws a OneNoteImportError if nothing at all can be read. */
export async function importOneNoteFile(
  file: File,
  repositories: Repositories,
  options: ImportOptions,
): Promise<ImportSummary> {
  const kind = checkFile(file);
  const { signal, onProgress, parentFolderId } = options;
  const summary = emptySummary();
  const folders = await ImportFolders.open(repositories.workspace, parentFolderId);

  try {
    for await (const message of readInWorker(file, kind, signal)) {
      switch (message.type) {
        case 'progress':
          onProgress(message.progress);
          break;
        case 'too-many-sections':
          summary.truncatedSections += message.leftOut;
          break;
        case 'section':
          await importSection(message, { ...options, file, repositories, folders, summary });
          break;
        case 'unreadable-section':
          if (message.isEncrypted) summary.skippedEncryptedSections += 1;
          else summary.skippedDamagedSections += 1;
          break;
        default:
          assertNever(message);
      }
    }
  } catch (error) {
    if (signal.aborted) summary.cancelled = true;
    else if (summary.importedPages > 0) summary.skippedDamagedSections += 1;
    else {
      const message = error instanceof Error ? error.message : 'This file could not be read.';
      throw new OneNoteImportError(message, { cause: error });
    }
  }
  return { ...summary, expandedFolderIds: folders.createdIds };
}

async function importSection(
  { section, images, groups, index, total }: SectionMessage,
  { file, repositories, folders, summary, signal, onProgress }: RunningImport,
): Promise<void> {
  const { pages } = section;
  const isFull = () => summary.importedPages >= ONENOTE_LIMITS.maxPagesTotal;
  summary.skippedDamagedPages += section.skipped_pages;
  if (pages.length === 0 || isFull()) {
    summary.truncatedPages += pages.length;
    return;
  }

  // A single section needs no folder for its notebook.
  const path = total > 1 ? [notebookName(file), ...groups] : groups;
  const folderId = await folders.createSection(section.name || `Section ${index + 1}`, path);
  const titles = new Set<string>();
  for (const [position, page] of pages.entries()) {
    if (isFull()) {
      summary.truncatedPages += pages.length - position;
      return;
    }
    const message = `Importing “${page.title}” (${summary.importedPages + 1})…`;
    onProgress({ message, done: index, total });
    signal.throwIfAborted();
    const title = claimName(page.title, titles);
    await importPage({ page, images, folderId, title }, repositories, summary);
  }
}

function checkFile(file: File): SourceKind {
  const kind = sourceKindOf(file);
  if (!kind) {
    throw new OneNoteImportError(
      'Unsupported file type. Export a .one section, .onepkg notebook, or OneNote web .zip file.',
    );
  }
  if (file.size === 0) throw new OneNoteImportError('This file is empty.');
  if (file.size > ONENOTE_LIMITS.maxFileBytes) {
    throw new OneNoteImportError(
      'This file is larger than 150 MB. Export one section (.one) at a time instead.',
    );
  }
  return kind;
}

function notebookName({ name }: File): string {
  return name.replace(/\.(onepkg|zip)$/i, '').trim() || 'OneNote import';
}
