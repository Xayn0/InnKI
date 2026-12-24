/**
 * User-facing archive actions: full downloads, sharing as a `.innki` file, and opening either one.
 * All actions report progress and errors in a toast, so they never reject.
 */
import { importPdf } from '@/features/pdf';
import {
  announceNewDocuments,
  getRepositories,
  openForReading,
  type AssetStore,
} from '@/services/persistence';
import {
  dismissProgress,
  reportFailure,
  reportIncomplete,
  reportMissingFiles,
  reportProgress,
  reportSuccess,
  reportUnopened,
  UserChanged,
} from './archiveToasts';
import { ARCHIVE_EXTENSION, ARCHIVE_MIME_TYPE, safeFileName } from './format';
import { readArchive, type OpenedArchive, type ReadArchiveOptions } from './readArchive';
import type { ArchiveSelection } from './selectItems';
import { writeArchive } from './writeArchive';

export interface OpenArchiveFileOptions {
  parentFolderId?: string | null;
  parentFolderName?: string | null;
}

/** Downloads everything of the user as one ZIP. `account` is null for guests. */
export async function downloadArchive(account: object | null): Promise<void> {
  reportProgress('Collecting your documents…');
  try {
    const { file, incomplete } = await writeArchive(
      openForReading(),
      { kind: 'backup', account },
      (done, total) => reportProgress(`Collecting your documents… ${done} of ${total}`),
    );
    saveFile(file, `InnKI ${today()}.zip`);
    if (incomplete.length === 0) reportSuccess('Your data is downloaded');
    else reportIncomplete('Some documents are missing or incomplete in the download', incomplete);
  } catch (error) {
    reportFailure('Your data could not be downloaded', error);
  }
}

/**
 * Hands the chosen documents and folders to the system to share them as one `.innki` file, or downloads
 * the file where that is not possible.
 */
export async function shareAsFile(selection: ArchiveSelection, name: string): Promise<void> {
  reportProgress(`Preparing “${name}”…`);
  try {
    const { file, incomplete } = await writeArchive(
      openForReading(),
      { kind: 'share', selection },
      (done, total) => reportProgress(`Preparing “${name}”… ${done} of ${total}`),
    );
    const filename = `${safeFileName(name)}${ARCHIVE_EXTENSION}`;
    const delivery = await deliverSharedFile(file, filename, name);
    if (delivery === 'cancelled') {
      dismissProgress();
    } else if (incomplete.length > 0) {
      reportIncomplete('Some documents are missing or incomplete in the shared file', incomplete);
    } else {
      reportSuccess(`${delivery === 'shared' ? 'Shared' : 'Saved'} “${filename}”`);
    }
  } catch (error) {
    reportFailure(`Could not share “${name}”`, error);
  }
}

/** Opens a download from the settings into a new folder with the date. */
export async function openDownloadArchive(file: File): Promise<void> {
  const folderName = `Download opened on ${today()}`;
  const opened = await openFile(file, 'Opening your documents…', { wrapInFolder: folderName });
  if (!opened) return;
  announceNewDocuments();
  const { documents, failed, incomplete } = opened;
  if (failed.length > 0) {
    reportIncomplete('Some documents could not be opened', failed);
  } else if (incomplete.length > 0) {
    reportMissingFiles(`Your documents are in “${folderName}”`, incomplete);
  } else {
    const verb = documents.length === 1 ? 'is' : 'are';
    reportSuccess(`${countDocuments(documents)} ${verb} in “${folderName}”`);
  }
}

/** Opens a shared file or a download into a folder, by default the top level. Null if it fails. */
export async function openArchiveFile(
  file: File,
  { parentFolderId = null, parentFolderName = null }: OpenArchiveFileOptions = {},
): Promise<OpenedArchive | null> {
  const opened = await openFile(file, `Opening “${file.name}”…`, { parentFolderId });
  if (!opened) return null;
  const summary = describeAdded(opened, parentFolderName);
  if (opened.failed.length > 0) {
    reportUnopened(`${summary}, but some documents could not be opened`, opened.failed);
  } else if (opened.incomplete.length > 0) {
    reportMissingFiles(summary, opened.incomplete);
  } else {
    reportSuccess(summary);
  }
  return opened;
}

/** Reports a failure itself, and returns null then. */
async function openFile(
  file: File,
  task: string,
  destination: Pick<ReadArchiveOptions, 'parentFolderId' | 'wrapInFolder'>,
): Promise<OpenedArchive | null> {
  const repositories = getRepositories();
  const requireSameUser = () => {
    if (getRepositories().workspace !== repositories.workspace) throw new UserChanged();
  };
  reportProgress(`Opening “${file.name}”…`);
  try {
    const opened = await readArchive(file, repositories, {
      ...destination,
      verifyPdf,
      onProgress: (done, total) => {
        requireSameUser();
        reportProgress(`${task} ${done} of ${total}`);
      },
    });
    requireSameUser();
    return opened;
  } catch (error) {
    reportFailure(`“${file.name}” could not be opened`, error);
    return null;
  }
}

async function deliverSharedFile(
  blob: Blob,
  filename: string,
  title: string,
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    for (const type of [ARCHIVE_MIME_TYPE, 'application/zip']) {
      const shareFile = new File([blob], filename, { type });
      const data = { files: [shareFile], title };
      if (!navigator.canShare(data)) continue;
      try {
        await navigator.share(data);
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
        // Transient activation expired or OS refused the share: fall back to downloading.
        break;
      }
    }
  }
  saveFile(blob, filename);
  return 'downloaded';
}

/** Opens the PDF as an upload would, without storing it. */
async function verifyPdf(pdf: Blob): Promise<void> {
  const nowhere: AssetStore = {
    put: async () => '',
    get: async () => pdf,
    delete: async () => {},
  };
  await importPdf(new File([pdf], 'document.pdf', { type: pdf.type }), nowhere);
}

function describeAdded(
  { folders, documents }: OpenedArchive,
  parentFolderName: string | null,
): string {
  const destination = parentFolderName ? ` to “${parentFolderName}”` : '';
  const [folder] = folders;
  const [document] = documents;
  if (!folder && document && documents.length === 1) {
    return `Added “${document.title}”${destination}`;
  }
  if (folder && folders.length === 1) {
    return `Added “${folder.name}” (${countDocuments(documents)})${destination}`;
  }
  return `Added ${countDocuments(documents)}${destination}`;
}

function countDocuments({ length }: unknown[]): string {
  return length === 1 ? '1 document' : `${length} documents`;
}

function today(): string {
  return new Date().toLocaleDateString('en-CA');
}

function saveFile(file: Blob, name: string): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  // Safari reads the file only after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
