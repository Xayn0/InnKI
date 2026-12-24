/**
 * Public API of the OneNote import feature.
 *
 * The WebAssembly parser lives in `public/onenote/` and is loaded lazily inside a Web Worker only
 * when the user actually imports a `.one`, `.onepkg`, or OneNote Web `.zip` file.
 */
import type { RunOneNoteImportOptions } from './actions/runOneNoteImport';
import type { ImportSummary } from './model/types';

export { isDirectOneNoteFile, isZipFile, ONENOTE_ACCEPT } from './model/limits';
export type { ImportProgress, ImportSummary } from './model/types';

export async function isOneNoteZip(file: Blob): Promise<boolean> {
  const { isOneNoteZip: check } = await import('./model/sniffZip');
  return check(file);
}

export async function importOneNoteFiles(
  files: File[],
  options?: RunOneNoteImportOptions,
): Promise<ImportSummary | null> {
  const { importOneNoteFiles: run } = await import('./actions/runOneNoteImport');
  return run(files, options);
}

export function loadOneNoteImportDialog() {
  return import('./components/OneNoteImportDialog').then((module) => ({
    default: module.OneNoteImportDialog,
  }));
}
