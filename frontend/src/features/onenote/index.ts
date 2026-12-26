import type { ImportOneNoteFilesOptions } from './actions/importOneNoteFiles';

export { isDirectOneNoteFile, isZipFile } from './model/oneNoteHelpers';
export type { ImportSummary } from './model/summary';

export async function isOneNoteZip(file: Blob): Promise<boolean> {
  const { isOneNoteZip: check } = await import('./model/oneNoteHelpers');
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
