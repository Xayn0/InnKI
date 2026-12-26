import { PdfImportError } from '@/features/pdf';
import { getRepositories, PersistenceError, type Repositories } from '@/services/persistence';
import { pickFiles } from '@/shared/lib/pickFiles';

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof PersistenceError || error instanceof PdfImportError
    ? error.message
    : fallback;
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatEdited(updatedAt: string, now = new Date()): string {
  const seconds = (now.getTime() - new Date(updatedAt).getTime()) / 1000;
  if (seconds < MINUTE) return 'Edited just now';
  if (seconds < HOUR) return `Edited ${relative.format(-Math.floor(seconds / MINUTE), 'minute')}`;
  if (seconds < DAY) return `Edited ${relative.format(-Math.floor(seconds / HOUR), 'hour')}`;
  if (seconds < 7 * DAY) return `Edited ${relative.format(-Math.floor(seconds / DAY), 'day')}`;
  return `Edited ${date.format(new Date(updatedAt))}`;
}

export function isStillHere({ workspace }: Repositories): boolean {
  return getRepositories().workspace === workspace;
}

export function pickPdfFiles(onPick: (files: File[]) => void): void {
  pickFiles({ accept: 'application/pdf,.pdf', multiple: true }, onPick);
}
