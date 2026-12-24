/**
 * Reads the list of folders, documents and files in an archive from outside. Entries that make no sense
 * are left out. What looks like an attack, or is too much, makes the whole archive unreadable.
 */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { contentPath, FORMAT_VERSION, LIBRARY_PATH, type ArchivedFile } from './format';
import type { ArchiveLimits } from './limits';
import { isRecord, readJson } from './readJson';
import { ArchiveError, isSafeArchivePath, type SafeZip } from './safeZip';

export type ListedFolder = Pick<FolderRecord, 'id' | 'parentId' | 'name'>;
export type ListedDocument = Pick<
  DocumentMeta,
  'id' | 'folderId' | 'kind' | 'title' | 'assetId' | 'pageCount'
>;

/** What an archive says about itself, apart from what only matters to its reader. */
export interface ListedLibrary {
  folders: ListedFolder[];
  documents: ListedDocument[];
  files: ArchivedFile[];
}

export function readLibrary(zip: SafeZip, limits: ArchiveLimits): ListedLibrary {
  const bytes = zip.read(LIBRARY_PATH, limits.maxJsonBytes);
  if (!bytes) throw new ArchiveError('This file is not a download or shared file from InnKI.');
  const library = readJson(bytes, limits);
  if (!isRecord(library)) throw new ArchiveError('This file is not a valid InnKI file.');
  requireKnownFormat(library);

  const folders = toList(library.folders);
  if (folders.length > limits.maxFolders) {
    throw new ArchiveError('This file has too many folders to open.');
  }
  const documents = toList(library.documents);
  if (documents.length > limits.maxDocuments) {
    throw new ArchiveError('This file has too many documents to open.');
  }
  return {
    folders: readFolders(folders, limits),
    documents: documents.flatMap((item) => readDocument(item, limits) ?? []),
    files: toList(library.files).flatMap((item) => readFile(item, limits) ?? []),
  };
}

function requireKnownFormat({ format = 'innki', version }: Record<string, unknown>): void {
  if (format !== 'innki' || !(Number(version) >= 1)) {
    throw new ArchiveError('This file is not a valid InnKI file.');
  }
  if (Number(version) > FORMAT_VERSION) {
    throw new ArchiveError('This file is from a newer version of InnKI. Reload the app first.');
  }
}

function readFolders(items: unknown[], limits: ArchiveLimits): ListedFolder[] {
  const byId = new Map<string, ListedFolder>();
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
    if (byId.has(item.id)) continue;
    const parentId = typeof item.parentId === 'string' ? item.parentId : null;
    byId.set(item.id, { id: item.id, parentId, name: cleanName(item.name, limits) });
  }
  for (const folder of byId.values()) {
    if (folder.parentId !== null && !byId.has(folder.parentId)) folder.parentId = null;
    requireShallow(folder, byId, limits);
  }
  return [...byId.values()];
}

/** Follows a folder up to the top level, where it has to arrive. */
function requireShallow(
  folder: ListedFolder,
  byId: ReadonlyMap<string, ListedFolder>,
  { maxFolderDepth }: ArchiveLimits,
): void {
  const path = new Set<ListedFolder>();
  let current: ListedFolder | undefined = folder;
  while (current) {
    if (path.has(current)) {
      throw new ArchiveError('This file has invalid folders and cannot be opened.');
    }
    path.add(current);
    if (path.size > maxFolderDepth) {
      throw new ArchiveError('This file has folders nested too deeply to open.');
    }
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
}

function readDocument(item: unknown, limits: ArchiveLimits): ListedDocument | null {
  if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') return null;
  if (!isSafeArchivePath(contentPath(item.id), limits)) {
    throw new ArchiveError('This file contains an invalid path and cannot be opened.');
  }
  return {
    id: item.id,
    folderId: typeof item.folderId === 'string' ? item.folderId : null,
    kind: item.kind === 'pdf' ? 'pdf' : 'draft',
    title: cleanName(item.title, limits),
    assetId: typeof item.assetId === 'string' ? item.assetId : undefined,
    pageCount: isPageCount(item.pageCount) ? item.pageCount : undefined,
  };
}

function readFile(item: unknown, limits: ArchiveLimits): ArchivedFile | null {
  if (!isRecord(item) || typeof item.id !== 'string' || typeof item.path !== 'string') return null;
  if (!item.path.startsWith('files/') || !isSafeArchivePath(item.path, limits)) {
    throw new ArchiveError('This file contains an invalid attachment path and cannot be opened.');
  }
  return {
    id: item.id,
    path: item.path,
    contentType: typeof item.contentType === 'string' ? item.contentType : '',
  };
}

function cleanName(name: string, { maxNameChars }: ArchiveLimits): string {
  // oxlint-disable-next-line no-control-regex
  const visible = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return visible.slice(0, maxNameChars) || 'Untitled';
}

function isPageCount(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 1;
}

function toList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
