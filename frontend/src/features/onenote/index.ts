/**
 * Public API of the import from OneNote. See ARCHITECTURE.md §3.6a. Everything but the check of file names
 * is loaded when it is used for the first time, and the parser with the first import.
 */
import type { ImportOneNoteFilesOptions } from './actions/importOneNoteFiles';

export { isDirectOneNoteFile, isZipFile } from './model/sourceKind';
export type { ImportSummary } from './model/summary';

export async function isOneNoteZip(file: Blob): Promise<boolean> {
  const { isOneNoteZip: check } = await import('./model/isOneNoteZip');
  return check(file);
}

export async function importOneNoteFiles(
  files: File[],
  options: ImportOneNoteFilesOptions,
): Promise<void> {
  const { importOneNoteFiles: run } = await import('./actions/importOneNoteFiles');
  return run(files, options);
}

export async function loadOneNoteImportDialog() {
  const { OneNoteImportDialog } = await import('./components/OneNoteImportDialog');
  return { default: OneNoteImportDialog };
}
