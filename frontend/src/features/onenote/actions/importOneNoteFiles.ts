/**
 * Imports OneNote files and reports about it in a toast, which can also cancel it. Everything that goes
 * wrong is shown there, so this never rejects.
 */
import { getRepositories } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { importOneNoteFile, OneNoteImportError } from '../import/importOneNoteFile';
import {
  addSummaries,
  emptySummary,
  formatImportSummary,
  type ImportSummary,
} from '../model/summary';
import { useImportStore } from '../state/importStore';
import type { ImportProgress } from '../worker/protocol';

const TOAST_ID = 'onenote-import';
/** Time to read what is missing. */
const LONG_TOAST_MS = 10_000;

export interface ImportOneNoteFilesOptions {
  /** The folder that everything goes into. Null for the top level. */
  parentFolderId: string | null;
  /** Called if there is anything new. */
  onImported: (summary: ImportSummary) => Promise<void> | void;
}

export async function importOneNoteFiles(
  files: File[],
  { parentFolderId, onImported }: ImportOneNoteFilesOptions,
): Promise<void> {
  if (useImportStore.getState().running) {
    toast.info('A OneNote import is already running.');
    return;
  }

  const repositories = getRepositories();
  const importing = new AbortController();
  const cancel = () => importing.abort();
  const onProgress = (progress: ImportProgress) => {
    // Somebody else must neither get the pages nor read their names.
    if (getRepositories().workspace !== repositories.workspace) return cancel();
    useImportStore.setState({ running: { progress, cancel } });
    toast.info(progress.message, {
      id: TOAST_ID,
      duration: Infinity,
      action: { label: 'Cancel', onClick: cancel },
    });
  };

  let summary = emptySummary();
  try {
    for (const file of files) {
      if (summary.cancelled) break;
      onProgress({ message: `Importing “${file.name}”…`, done: 0, total: 1 });
      try {
        const options = { parentFolderId, signal: importing.signal, onProgress };
        summary = addSummaries(summary, await importOneNoteFile(file, repositories, options));
      } catch (error) {
        console.error('A OneNote file could not be imported', error);
        if (files.length === 1) return reportFailure(file, error);
        summary.skippedDamagedSections += 1;
      }
    }
  } finally {
    useImportStore.setState({ running: null });
  }

  if (summary.importedPages > 0) await onImported(summary);
  reportSummary(summary);
}

function reportFailure(file: File, error: unknown): void {
  toast.error(`Could not import “${file.name}”`, {
    id: TOAST_ID,
    description:
      error instanceof OneNoteImportError
        ? error.message
        : 'Check that this is a .one, .onepkg, or OneNote web .zip file.',
  });
}

function reportSummary(summary: ImportSummary): void {
  const { tone, title, description } = formatImportSummary(summary);
  toast[tone](title, {
    id: TOAST_ID,
    description,
    duration: description ? LONG_TOAST_MS : undefined,
  });
}
