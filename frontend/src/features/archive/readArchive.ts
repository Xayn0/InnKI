/**
 * Opens a shared `.innki` file or a download. It may come from anybody, so nothing in it is trusted:
 * safeZip.ts bounds its size, readLibrary.ts, documentContent.ts and validateFile.ts check what is in it, and
 * everything gets new ids. How much is too much is in limits.ts.
 */
import type {
  DocumentContent,
  DocumentMeta,
  FolderRecord,
  Repositories,
} from '@/services/persistence';
import { ArchiveFiles } from './ArchiveFiles';
import { ArchiveTarget } from './ArchiveTarget';
import { readForeignContent, replaceFileIds } from './documentContent';
import { contentPath } from './format';
import { ARCHIVE_LIMITS, type ArchiveLimits } from './limits';
import { readJson } from './readJson';
import { readLibrary, type ListedDocument } from './readLibrary';
import { ArchiveError, SafeZip } from './safeZip';
import type { FileKind } from './validateFile';

export interface ReadArchiveOptions {
  /** The folder that receives the archive. Null, the default, is the top level. */
  parentFolderId?: string | null;
  /** Puts everything into a new folder with this name. */
  wrapInFolder?: string;
  /** Rejects when a PDF cannot be opened. */
  verifyPdf?: (file: Blob) => Promise<void>;
  /** Tests are faster with smaller ones. */
  limits?: ArchiveLimits;
  onProgress?: (done: number, total: number) => void;
}

export interface OpenedArchive {
  /** All new documents, in the order of the archive. */
  documents: DocumentMeta[];
  /** The new folders that are not inside of another one of the archive. */
  folders: FolderRecord[];
  /** Titles of documents that could not be opened. */
  failed: string[];
  /** Titles of opened documents that lack a PDF or picture. Everything else is there. */
  incomplete: string[];
}

/** Rejects when nothing could be opened, and leaves nothing behind then. */
export async function readArchive(
  file: Blob,
  { workspace, assets }: Repositories,
  options: ReadArchiveOptions = {},
): Promise<OpenedArchive> {
  const { parentFolderId = null, wrapInFolder, verifyPdf, onProgress } = options;
  const limits = options.limits ?? ARCHIVE_LIMITS;
  const zip = await SafeZip.open(file, limits);
  const library = readLibrary(zip, limits);
  const total = library.documents.length;
  if (total === 0) throw new ArchiveError('This file has no documents.');

  const files = new ArchiveFiles({ zip, listed: library.files, assets, limits, verifyPdf });
  const target = wrapInFolder
    ? await ArchiveTarget.newFolder(workspace, wrapInFolder, parentFolderId)
    : await ArchiveTarget.existing(workspace, parentFolderId);
  const failures: Array<{ title: string; error: unknown }> = [];
  const incomplete = new Set<string>();
  try {
    await target.addFolders(library.folders);
    for (const [index, document] of library.documents.entries()) {
      onProgress?.(index, total);
      try {
        const content = readDocument(zip, document, limits);
        const { isComplete } = await storeDocument(document, content, files, target);
        if (!isComplete) incomplete.add(document.title);
      } catch (error) {
        console.error('A document could not be opened from the archive', error);
        failures.push({ title: document.title, error });
      }
    }
    if (failures.length === total) throw reasonOf(failures.map(({ error }) => error));
  } catch (error) {
    await target.removeAll();
    throw error;
  }
  return {
    documents: target.documents,
    folders: target.folders,
    failed: failures.map(({ title }) => title),
    incomplete: [...incomplete],
  };
}

function readDocument(
  zip: SafeZip,
  { id }: ListedDocument,
  limits: ArchiveLimits,
): DocumentContent {
  const bytes = zip.read(contentPath(id), limits.maxJsonBytes);
  if (!bytes) throw new Error(`The archive has no content for the document ${id}.`);
  return readForeignContent(readJson(bytes, limits), limits);
}

/** The document is complete if all of its files are there. */
async function storeDocument(
  document: ListedDocument,
  content: DocumentContent,
  files: ArchiveFiles,
  target: ArchiveTarget,
): Promise<{ isComplete: boolean }> {
  const wanted = findFiles(document, content);
  const { newIds, addedIds, isComplete } = await files.store(wanted, hasWriting(content));
  const newIdOf = (id: string) => newIds.get(id) ?? id;
  const { kind, title, folderId, assetId, pageCount } = document;
  try {
    await target.addDocument({
      kind,
      title,
      folderId,
      pageCount,
      assetId: assetId === undefined ? undefined : newIdOf(assetId),
      content: replaceFileIds(content, newIdOf),
    });
  } catch (error) {
    await files.discard(addedIds);
    throw error;
  }
  return { isComplete };
}

/** The files of a document, and what it uses them for. */
function findFiles({ assetId }: ListedDocument, { scene }: DocumentContent): Map<string, FileKind> {
  const kinds = new Map<string, FileKind>();
  if (assetId !== undefined) kinds.set(assetId, 'pdf');
  for (const element of Object.values(scene.elements)) {
    if (!('assetId' in element)) continue;
    const kind = element.type === 'pdf-page' ? 'pdf' : 'image';
    if ((kinds.get(element.assetId) ?? kind) !== kind) {
      throw new ArchiveError('A file inside this archive is used with conflicting types.');
    }
    kinds.set(element.assetId, kind);
  }
  return kinds;
}

/** Whether there is anything in the document apart from its files. */
function hasWriting({ scene, thread }: DocumentContent): boolean {
  return thread.length > 0 || Object.values(scene.elements).some((item) => !('assetId' in item));
}

/** The first reason that is written for users. */
function reasonOf(errors: unknown[]): ArchiveError {
  return (
    errors.find((error) => error instanceof ArchiveError) ??
    new ArchiveError('None of the documents in this file could be opened.')
  );
}
