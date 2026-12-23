/**
 * Opens a file from "Download my data" again. Everything gets new ids and goes into a folder of its own,
 * so it can neither replace nor get mixed up with what is already there, and it can come from another
 * account. The file may have been changed by anyone, so nothing in it is taken for granted.
 */
import { strFromU8, unzipSync } from 'fflate';
import { readScene, type Camera } from '@/features/canvas';
import {
  collectSceneAssetIds,
  parentsFirst,
  referencedAssetIds,
  type DocumentContent,
  type DocumentMeta,
  type Repositories,
  type StoredChatMessage,
} from '@/services/persistence';
import {
  contentPath,
  FORMAT_VERSION,
  LIBRARY_PATH,
  type ArchivedFile,
  type ArchivedLibrary,
} from './format';

/** `message` is written for users and can be shown as is. */
export class ArchiveError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ArchiveError';
  }
}

export interface OpenedArchive {
  opened: number;
  /** Titles of documents that could not be opened. */
  failed: string[];
  /** Titles of opened documents that lack a PDF or a picture. Everything else in them is there. */
  incomplete: string[];
}

/** Rejects when nothing could be opened, and leaves nothing behind then. */
export async function readArchive(
  file: Blob,
  { workspace, assets }: Repositories,
  folderName: string,
  onProgress: (done: number, total: number) => void,
): Promise<OpenedArchive> {
  const archive = new Uint8Array(await file.arrayBuffer());
  const library = readLibrary(archive);
  const files = new Map(library.files.map((entry) => [entry.id, entry]));
  const newFileIds = new Map<string, string>();
  const failed: string[] = [];
  const incomplete: string[] = [];

  const top = await workspace.createFolder({ name: folderName, parentId: null });
  try {
    const folderIds = new Map<string | null, string>([[null, top.id]]);
    for (const { id, name, parentId } of parentsFirst(library.folders)) {
      const parent = folderIds.get(parentId) ?? top.id;
      folderIds.set(id, (await workspace.createFolder({ name, parentId: parent })).id);
    }

    /** Stores a file at its first use, and returns its new id. Null when the archive lacks it. */
    const addFile = async (id: string): Promise<string | null> => {
      const known = newFileIds.get(id);
      if (known) return known;
      const file = findFile(archive, files.get(id));
      if (!file) return null;
      const newId = await assets.put(file, { contentType: file.type });
      newFileIds.set(id, newId);
      return newId;
    };

    const addDocument = async ({ id, folderId, assetId, ...document }: DocumentMeta) => {
      const content = readContent(JSON.parse(strFromU8(readEntry(archive, contentPath(id)))));
      const sceneAssetIds = collectSceneAssetIds(content.scene);
      const newIds = new Map<string, string>();
      for (const fileId of referencedAssetIds({ assetId, sceneAssetIds })) {
        const newId = await addFile(fileId);
        // Its old id stays, which still finds the file if this is where the download is from.
        newIds.set(fileId, newId ?? fileId);
        if (!newId && !incomplete.includes(document.title)) incomplete.push(document.title);
      }
      await workspace.createDocument({
        kind: document.kind === 'pdf' ? 'pdf' : 'draft',
        title: document.title,
        pageCount: document.pageCount,
        folderId: folderIds.get(folderId) ?? top.id,
        assetId: assetId && newIds.get(assetId),
        content: withNewFiles(content, newIds),
      });
    };

    for (const [index, document] of library.documents.entries()) {
      onProgress(index, library.documents.length);
      try {
        await addDocument(document);
      } catch (error) {
        console.error('A document could not be opened from the archive', error);
        failed.push(document.title);
      }
    }
    const opened = library.documents.length - failed.length;
    if (opened === 0) throw new ArchiveError('None of the documents in this file could be opened.');
    return { opened, failed, incomplete };
  } catch (error) {
    await workspace.deleteFolder(top.id).catch(() => {});
    throw error;
  }
}

function readLibrary(archive: Uint8Array): ArchivedLibrary {
  let library: Partial<ArchivedLibrary>;
  try {
    library = JSON.parse(strFromU8(readEntry(archive, LIBRARY_PATH))) as Partial<ArchivedLibrary>;
  } catch (error) {
    throw new ArchiveError('This file is not a download from InnKI.', { cause: error });
  }
  if (Number(library.version) > FORMAT_VERSION) {
    throw new ArchiveError('This file is from a newer version of InnKI. Reload the app first.');
  }
  return {
    format: 'innki',
    version: FORMAT_VERSION,
    folders: listOf(library.folders, 'name'),
    documents: listOf(library.documents, 'title'),
    files: listOf(library.files, 'path'),
  };
}

/** A missing file is no reason to give up the writing around it. */
function findFile(archive: Uint8Array, entry: ArchivedFile | undefined): Blob | null {
  if (!entry) return null;
  try {
    return new Blob([readEntry(archive, entry.path)], { type: entry.contentType });
  } catch (error) {
    console.error('A file is missing in the archive', error);
    return null;
  }
}

/** Unpacks one file. All of them at once would need twice the memory. */
function readEntry(archive: Uint8Array, path: string): Uint8Array<ArrayBuffer> {
  const entry = unzipSync(archive, { filter: ({ name }) => name === path })[path];
  if (!entry) throw new Error(`The archive has no ${path}.`);
  return new Uint8Array(entry);
}

/** The entries that have an id and the one text that everything else depends on. */
function listOf<T extends { id: string }>(value: T[] | undefined, required: keyof T): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry) => typeof entry?.id === 'string' && typeof entry[required] === 'string',
  );
}

/** The valid parts of a stored content. */
export function readContent(value: Partial<DocumentContent> | null): DocumentContent {
  return {
    scene: readScene(value?.scene),
    camera: isCamera(value?.camera) ? value.camera : null,
    thread: Array.isArray(value?.thread) ? value.thread.filter(isMessage) : [],
  };
}

function isCamera(value: unknown): value is Camera {
  const { x, y, zoom } = (value ?? {}) as Partial<Camera>;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(zoom) && Number(zoom) > 0;
}

function isMessage(value: unknown): value is StoredChatMessage {
  const { id, role, text, createdAt, threadId } = (value ?? {}) as Partial<StoredChatMessage>;
  return (
    typeof id === 'string' &&
    (role === 'user' || role === 'assistant') &&
    typeof text === 'string' &&
    typeof createdAt === 'string' &&
    (threadId === undefined || typeof threadId === 'string')
  );
}

/** The same content with its pictures and PDF pages pointing to the files as they are stored now. */
function withNewFiles(content: DocumentContent, newIds: Map<string, string>): DocumentContent {
  const elements = { ...content.scene.elements };
  for (const element of Object.values(elements)) {
    if (!('assetId' in element)) continue;
    const assetId = newIds.get(element.assetId) ?? element.assetId;
    elements[element.id] = { ...element, assetId };
  }
  return { ...content, scene: { ...content.scene, elements } };
}
