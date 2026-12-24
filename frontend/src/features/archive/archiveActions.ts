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
  type Repositories,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { ARCHIVE_EXTENSION, ARCHIVE_MIME_TYPE, safeFileName } from './format';
import { ArchiveError, readArchive, type OpenedArchive } from './readArchive';
import type { ArchiveSelection } from './selectItems';
import { writeArchive } from './writeArchive';

const TOAST_ID = 'archive';

export interface OpenArchiveFileOptions {
  parentFolderId?: string | null;
  parentFolderName?: string | null;
}

/** Downloads everything of the user as one ZIP. `account` is null for guests. */
export async function downloadArchive(account: object | null): Promise<void> {
  progress('Collecting your documents…');
  try {
    const { file, incomplete } = await writeArchive(
      openForReading(),
      { kind: 'backup', account },
      { onProgress: (done, total) => progress(`Collecting your documents… ${done} of ${total}`) },
    );
    saveFile(file, `InnKI ${today()}.zip`);
    if (incomplete.length === 0) toast.success('Your data is downloaded', { id: TOAST_ID });
    else reportIncomplete('Some documents are missing or incomplete in the download', incomplete);
  } catch (error) {
    reportFailure('Your data could not be downloaded', error);
  }
}

/** Opens an archive from Settings > Account > "Open a download…", into a dated folder. */
export async function openDownloadArchive(file: File): Promise<void> {
  const repositories = getRepositories();
  progress(`Opening “${file.name}”…`);
  try {
    const folderName = `Download opened on ${today()}`;
    const { opened, failed, incomplete } = await readArchive(file, repositories, {
      wrapInFolder: folderName,
      verifyPdf: verifyPdfInBrowser,
      onProgress: (done, total) => {
        requireSameUser(repositories);
        progress(`Opening your documents… ${done} of ${total}`);
      },
    });
    requireSameUser(repositories);
    announceNewDocuments();
    const count = opened === 1 ? '1 document is' : `${opened} documents are`;
    if (failed.length > 0) reportIncomplete('Some documents could not be opened', failed);
    else if (incomplete.length > 0) reportMissingFiles(folderName, incomplete);
    else toast.success(`${count} in “${folderName}”`, { id: TOAST_ID });
  } catch (error) {
    reportFailure(`“${file.name}” could not be opened`, error);
  }
}

/**
 * Exports the chosen documents and folders as a single `.innki` file without any account data.
 * Offers the system share sheet where supported (`navigator.canShare`), otherwise downloads.
 */
export async function shareAsFile(
  selection: ArchiveSelection,
  suggestedName: string,
): Promise<void> {
  progress(`Preparing “${suggestedName}”…`);
  try {
    const { file, incomplete } = await writeArchive(
      openForReading(),
      { kind: 'share', selection },
      {
        onProgress: (done, total) => progress(`Preparing “${suggestedName}”… ${done} of ${total}`),
      },
    );
    const filename = `${safeFileName(suggestedName)}${ARCHIVE_EXTENSION}`;
    const delivery = await deliverSharedFile(file, filename, suggestedName);
    if (delivery === 'cancelled') {
      toast.dismiss(TOAST_ID);
      return;
    }
    if (incomplete.length > 0) {
      reportIncomplete('Some documents are missing or incomplete in the shared file', incomplete);
    } else if (delivery === 'shared') {
      toast.success(`Shared “${filename}”`, { id: TOAST_ID });
    } else {
      toast.success(`Saved “${filename}”`, { id: TOAST_ID });
    }
  } catch (error) {
    reportFailure(`Could not share “${suggestedName}”`, error);
  }
}

/**
 * Opens a `.innki` or `.zip` file into `parentFolderId` (null = top level). Returns what was added,
 * or null on failure.
 */
export async function openArchiveFile(
  file: File,
  { parentFolderId = null, parentFolderName = null }: OpenArchiveFileOptions = {},
): Promise<OpenedArchive | null> {
  const repositories = getRepositories();
  progress(`Opening “${file.name}”…`);
  try {
    const result = await readArchive(file, repositories, {
      parentFolderId,
      verifyPdf: verifyPdfInBrowser,
      onProgress: (done, total) => {
        requireSameUser(repositories);
        progress(`Opening “${file.name}”… ${done} of ${total}`);
      },
    });
    requireSameUser(repositories);
    const summary = describeAdded(result, parentFolderName);
    if (result.failed.length > 0) {
      toast.error(`${summary}, but some documents could not be opened`, {
        id: TOAST_ID,
        description: listTitles(result.failed),
        duration: Infinity,
      });
    } else if (result.incomplete.length > 0) {
      toast.info(summary, {
        id: TOAST_ID,
        description: `A PDF or picture was missing in the file: ${listTitles(result.incomplete)}. Everything else is there.`,
        duration: Infinity,
      });
    } else {
      toast.success(summary, { id: TOAST_ID });
    }
    return result;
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

const NOOP_ASSET_STORE: AssetStore = {
  put: async () => '',
  get: async () => {
    throw new Error('Unused');
  },
  delete: async () => {},
};

/** Validates a PDF attachment with pdf.js before it is stored in the user's library. */
async function verifyPdfInBrowser(blob: Blob): Promise<void> {
  const file = new File([blob], 'document.pdf', { type: 'application/pdf' });
  await importPdf(file, NOOP_ASSET_STORE);
}

function describeAdded(result: OpenedArchive, parentFolderName: string | null): string {
  const destination = parentFolderName ? ` to “${parentFolderName}”` : '';
  const [singleFolder] = result.folders;
  const [singleDoc] = result.documents;
  if (result.folders.length === 0 && result.documents.length === 1 && singleDoc) {
    return `Added “${singleDoc.title}”${destination}`;
  }
  if (result.folders.length === 1 && singleFolder) {
    const docs = result.opened === 1 ? '1 document' : `${result.opened} documents`;
    return `Added “${singleFolder.name}” (${docs})${destination}`;
  }
  const count = result.opened === 1 ? '1 document' : `${result.opened} documents`;
  return `Added ${count}${destination}`;
}

function progress(message: string): void {
  toast.info(message, { id: TOAST_ID, duration: Infinity });
}

function reportIncomplete(message: string, titles: string[]): void {
  toast.error(message, {
    id: TOAST_ID,
    description: `${listTitles(titles)}. Check your connection and try again.`,
    duration: Infinity,
  });
}

/** Trying again would not help: the archive itself lacks the files. */
function reportMissingFiles(folderName: string, titles: string[]): void {
  toast.info(`Your documents are in “${folderName}”`, {
    id: TOAST_ID,
    description: `A PDF or picture was missing in the file: ${listTitles(titles)}. Everything else is there.`,
    duration: Infinity,
  });
}

function listTitles(titles: string[]): string {
  const shown = titles.slice(0, 3).map((title) => `“${title}”`);
  const more = titles.length > shown.length ? ` and ${titles.length - shown.length} more` : '';
  return `${shown.join(', ')}${more}`;
}

class UserChanged extends Error {}

/** The next user must neither get the documents nor read their names. */
function requireSameUser({ workspace }: Repositories): void {
  if (getRepositories().workspace !== workspace) throw new UserChanged();
}

function reportFailure(message: string, error: unknown): void {
  if (error instanceof UserChanged) {
    toast.info('Opening the file was stopped', {
      id: TOAST_ID,
      description: 'You signed in or out before it was done. Open it again.',
    });
    return;
  }
  console.error(message, error);
  const description =
    error instanceof ArchiveError ? error.message : 'Check your connection and try again.';
  toast.error(message, { id: TOAST_ID, description });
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
