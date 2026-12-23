/** "Download my data" and "Open a download". Both report in a toast, so they never reject. */
import { announceNewDocuments, getRepositories, openForReading } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { ArchiveError, readArchive } from './readArchive';
import { writeArchive } from './writeArchive';

const TOAST_ID = 'archive';

/** `account` is what InnKI knows about the user, or null for guests. */
export async function downloadArchive(account: object | null): Promise<void> {
  progress('Collecting your documents…');
  try {
    const { file, incomplete } = await writeArchive(openForReading(), account, (done, total) =>
      progress(`Collecting your documents… ${done} of ${total}`),
    );
    saveFile(file, `InnKI ${today()}.zip`);
    if (incomplete.length === 0) toast.success('Your data is downloaded', { id: TOAST_ID });
    else reportIncomplete('Some documents are missing or incomplete in the download', incomplete);
  } catch (error) {
    reportFailure('Your data could not be downloaded', error);
  }
}

export async function openArchive(file: File): Promise<void> {
  progress(`Opening “${file.name}”…`);
  try {
    const folderName = `Download opened on ${today()}`;
    const { opened, failed, incomplete } = await readArchive(
      file,
      getRepositories(),
      folderName,
      (done, total) => progress(`Opening your documents… ${done} of ${total}`),
    );
    announceNewDocuments();
    const count = opened === 1 ? '1 document is' : `${opened} documents are`;
    if (failed.length > 0) reportIncomplete('Some documents could not be opened', failed);
    else if (incomplete.length > 0) reportMissingFiles(folderName, incomplete);
    else toast.success(`${count} in “${folderName}”`, { id: TOAST_ID });
  } catch (error) {
    reportFailure(`“${file.name}” could not be opened`, error);
  }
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

/** Trying again would not help: the download itself lacks the files. */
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

function reportFailure(message: string, error: unknown): void {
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
