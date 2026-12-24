/**
 * Public API of the archive feature: sharing documents/folders as `.innki` files, downloading full
 * backups, opening either one, and pictures of documents that are not open. Heavy ZIP and rendering
 * code is loaded lazily on first use.
 */
import type { CanvasSnapshot, Rect, SceneData } from '@/features/canvas';
import type { OpenArchiveFileOptions } from './archiveActions';
import type { OpenedArchive } from './readArchive';
import type { ArchiveSelection } from './selectItems';

export { ARCHIVE_ACCEPT, ARCHIVE_EXTENSION, isArchiveFile, safeFileName } from './format';
export type { ArchiveSelection, OpenArchiveFileOptions, OpenedArchive };

export async function downloadArchive(account: object | null): Promise<void> {
  const { downloadArchive: run } = await import('./archiveActions');
  return run(account);
}

export async function openDownloadArchive(file: File): Promise<void> {
  const { openDownloadArchive: run } = await import('./archiveActions');
  return run(file);
}

export async function shareAsFile(
  selection: ArchiveSelection,
  suggestedName: string,
): Promise<void> {
  const { shareAsFile: run } = await import('./archiveActions');
  return run(selection, suggestedName);
}

export async function openArchiveFile(
  file: File,
  options?: OpenArchiveFileOptions,
): Promise<OpenedArchive | null> {
  const { openArchiveFile: run } = await import('./archiveActions');
  return run(file, options);
}

/** A picture of a part of a document, which need not be open. Blocks appear as readable text. */
export async function renderPart(
  scene: SceneData,
  area: Rect,
  maxSidePx: number,
): Promise<CanvasSnapshot> {
  const { renderPart: run } = await import('./renderPictures');
  return run(scene, area, maxSidePx);
}
