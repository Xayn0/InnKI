/**
 * User-facing OneNote import runner: handles one or more dropped/picked files sequentially, shows
 * cancellable progress in a toast, and reports a plain-English summary at the end. Never rejects.
 */
import { getRepositories } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { importOneNoteFile, OneNoteImportError } from '../import/importOneNote';
import { formatImportSummary } from '../model/summary';
import { emptySummary, type ImportSummary } from '../model/types';
import { useOneNoteImportStore } from '../state/importStore';

const TOAST_ID = 'onenote-import';

export interface RunOneNoteImportOptions {
  parentFolderId?: string | null;
  /** Called once files have been written so the workspace can refresh and reveal folders. */
  onImported?: (summary: ImportSummary) => Promise<void> | void;
}

/** Imports the given OneNote files one by one. Reports progress and outcomes via toasts. */
export async function importOneNoteFiles(
  files: File[],
  options: RunOneNoteImportOptions = {},
): Promise<ImportSummary | null> {
  if (files.length === 0) return null;
  const store = useOneNoteImportStore.getState();
  if (store.status === 'running') {
    toast.info('A OneNote import is already running.');
    return null;
  }

  const combined = emptySummary();
  const repositories = getRepositories();

  for (const file of files) {
    const controller = useOneNoteImportStore.getState().begin(file.name);
    const showProgress = (message: string) => {
      toast.info(message, {
        id: TOAST_ID,
        duration: Infinity,
        action: { label: 'Cancel', onClick: () => controller.abort() },
      });
    };

    showProgress(`Importing “${file.name}”…`);

    try {
      const part = await importOneNoteFile(file, repositories, {
        parentFolderId: options.parentFolderId ?? null,
        signal: controller.signal,
        onProgress: (progress) => {
          // Somebody else must neither get the pages nor read their names.
          if (getRepositories().workspace !== repositories.workspace) return controller.abort();
          useOneNoteImportStore.getState().setProgress(progress);
          showProgress(progress.message);
        },
      });
      mergeSummaries(combined, part);
      if (part.cancelled) break;
    } catch (error) {
      if (files.length === 1 && combined.importedPages === 0) {
        const description =
          error instanceof OneNoteImportError
            ? error.message
            : 'Check that this is a .one, .onepkg, or OneNote web .zip file.';
        toast.error(`Could not import “${file.name}”`, {
          id: TOAST_ID,
          description,
        });
        useOneNoteImportStore.getState().finish();
        return null;
      }
      combined.skippedDamagedSections += 1;
    } finally {
      useOneNoteImportStore.getState().finish();
    }
  }

  if (combined.importedPages > 0) {
    await options.onImported?.(combined);
  }

  const formatted = formatImportSummary(combined);
  const show =
    formatted.tone === 'success'
      ? toast.success
      : formatted.tone === 'error'
        ? toast.error
        : toast.info;
  show(formatted.title, {
    id: TOAST_ID,
    description: formatted.description,
    duration: formatted.description ? 10_000 : undefined,
  });

  return combined;
}

function mergeSummaries(target: ImportSummary, part: ImportSummary): void {
  target.importedPages += part.importedPages;
  target.createdFolders += part.createdFolders;
  target.firstDocumentId ??= part.firstDocumentId;
  target.rootFolderId ??= part.rootFolderId;
  for (const id of part.expandedFolderIds) {
    if (target.expandedFolderIds.length < 5 && !target.expandedFolderIds.includes(id)) {
      target.expandedFolderIds.push(id);
    }
  }
  target.skippedAudio += part.skippedAudio;
  target.skippedVideo += part.skippedVideo;
  target.skippedAttachments += part.skippedAttachments;
  target.skippedImages += part.skippedImages;
  target.skippedOther += part.skippedOther;
  target.skippedEncryptedSections += part.skippedEncryptedSections;
  target.skippedDamagedSections += part.skippedDamagedSections;
  target.skippedDamagedPages += part.skippedDamagedPages;
  target.skippedTooLargePages += part.skippedTooLargePages;
  target.truncatedSections += part.truncatedSections;
  target.truncatedPages += part.truncatedPages;
  target.truncatedStrokesPages += part.truncatedStrokesPages;
  target.cancelled = target.cancelled || part.cancelled;
}
