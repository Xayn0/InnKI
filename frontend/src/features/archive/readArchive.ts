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
  parentFolderId?: string | null;

  wrapInFolder?: string;

  verifyPdf?: (file: Blob) => Promise<void>;

  limits?: ArchiveLimits;
  onProgress?: (done: number, total: number) => void;
}

export interface OpenedArchive {
  documents: DocumentMeta[];

  folders: FolderRecord[];

  failed: string[];

  incomplete: string[];
}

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

function hasWriting({ scene, thread }: DocumentContent): boolean {
  return thread.length > 0 || Object.values(scene.elements).some((item) => !('assetId' in item));
}

function reasonOf(errors: unknown[]): ArchiveError {
  return (
    errors.find((error) => error instanceof ArchiveError) ??
    new ArchiveError('None of the documents in this file could be opened.')
  );
}
