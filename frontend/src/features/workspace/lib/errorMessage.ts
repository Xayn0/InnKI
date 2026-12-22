import { PdfImportError } from '@/features/pdf';
import { PersistenceError } from '@/services/persistence';

/** The message of errors that are written for users, or `fallback` for anything unexpected. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof PersistenceError || error instanceof PdfImportError
    ? error.message
    : fallback;
}
