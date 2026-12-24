/** What an archive action says while it runs and when it is done. Each toast replaces the one before. */
import { toast, type ToastOptions } from '@/shared/ui';
import { ArchiveError } from './safeZip';

const TOAST_ID = 'archive';

/** Somebody else is signed in now. They must neither get the documents nor read their names. */
export class UserChanged extends Error {}

export function reportProgress(message: string): void {
  toast.info(message, { id: TOAST_ID, duration: Infinity });
}

export function reportSuccess(message: string): void {
  toast.success(message, { id: TOAST_ID });
}

export function dismissProgress(): void {
  toast.dismiss(TOAST_ID);
}

export function reportIncomplete(message: string, titles: string[]): void {
  const description = `${listTitles(titles)}. Check your connection and try again.`;
  toast.error(message, untilRead(description));
}

/** Trying again would not help: the archive itself lacks the files. */
export function reportMissingFiles(message: string, titles: string[]): void {
  const missing = `A PDF or picture was missing in the file: ${listTitles(titles)}.`;
  toast.info(message, untilRead(`${missing} Everything else is there.`));
}

export function reportUnopened(message: string, titles: string[]): void {
  toast.error(message, untilRead(listTitles(titles)));
}

export function reportFailure(message: string, error: unknown): void {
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

function untilRead(description: string): ToastOptions {
  return { id: TOAST_ID, description, duration: Infinity };
}

function listTitles(titles: string[]): string {
  const shown = titles.slice(0, 3).map((title) => `“${title}”`);
  const more = titles.length > shown.length ? ` and ${titles.length - shown.length} more` : '';
  return `${shown.join(', ')}${more}`;
}
