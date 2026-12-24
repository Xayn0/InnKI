/**
 * Opens a shared `.innki` file or a downloaded `.zip` archive.
 *
 * Everything gets brand-new ids so an opened file can never replace existing documents or collide
 * with another account. Every byte is treated as untrusted: packed/unpacked size, entry count,
 * paths, folder nesting, element counts, stroke sizes and binary file types are all validated.
 */
import { strFromU8 } from 'fflate';
import { readScene, type Camera } from '@/features/canvas';
import {
  collectSceneAssetIds,
  parentsFirst,
  referencedAssetIds,
  type DocumentContent,
  type DocumentMeta,
  type FolderRecord,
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
import { ARCHIVE_LIMITS, type ArchiveLimits } from './limits';
import { ArchiveError, isSafeArchivePath, SafeZip } from './safeZip';
import { validateAssetBytes, type AllowedMime } from './validateFile';

export { ArchiveError };

export interface ReadArchiveOptions {
  /** Folder that receives the archive's top-level items. Null for the top level. */
  parentFolderId?: string | null;
  /** When set, wraps the archive's root items inside a new folder with this name. */
  wrapInFolder?: string;
  /** Optional browser-side PDF parser verification (e.g. pdf.js). */
  verifyPdf?: (file: Blob) => Promise<void>;
  /** Override security limits (for fast unit tests). */
  limits?: ArchiveLimits;
  onProgress?: (done: number, total: number) => void;
}

export interface OpenedArchive {
  opened: number;
  /** Newly created documents in archive order. */
  documents: DocumentMeta[];
  /** Top-level folders created directly inside the target folder (or wrapper folder). */
  folders: FolderRecord[];
  /** Titles of documents that could not be opened. */
  failed: string[];
  /** Titles of opened documents that lacked a PDF or picture. Everything else is there. */
  incomplete: string[];
}

interface VerifiedAsset {
  originalId: string;
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: AllowedMime;
}

/** Rejects when nothing could be opened, and leaves nothing behind then. */
export async function readArchive(
  file: Blob,
  { workspace, assets }: Repositories,
  options: ReadArchiveOptions = {},
): Promise<OpenedArchive> {
  const {
    parentFolderId = null,
    wrapInFolder,
    verifyPdf,
    limits = ARCHIVE_LIMITS,
    onProgress = () => {},
  } = options;

  const zip = await SafeZip.open(file, limits);
  const library = readLibrary(zip, limits);
  if (library.documents.length === 0) {
    throw new ArchiveError('This file has no documents.');
  }

  const files = new Map(library.files.map((entry) => [entry.id, entry]));
  const [existingFolders, existingDocuments] = await Promise.all([
    workspace.listFolders(),
    workspace.listDocuments(),
  ]);
  const takenFolderNames = new Set(
    existingFolders.filter((f) => f.parentId === parentFolderId).map(({ name }) => name),
  );
  const takenDocTitles = new Set(
    existingDocuments.filter((d) => d.folderId === parentFolderId).map(({ title }) => title),
  );

  const createdTopFolderIds: string[] = [];
  const createdTopDocumentIds: string[] = [];
  const createdFolders: FolderRecord[] = [];
  const createdDocuments: DocumentMeta[] = [];
  const newFileIds = new Map<string, string>();
  const failed: string[] = [];
  const incomplete: string[] = [];
  let firstArchiveError: ArchiveError | null = null;

  try {
    const rootFolder = wrapInFolder
      ? await workspace.createFolder({ name: wrapInFolder, parentId: parentFolderId })
      : null;
    if (rootFolder) createdTopFolderIds.push(rootFolder.id);

    const baseFolderId = rootFolder ? rootFolder.id : parentFolderId;
    const folderIds = new Map<string | null, string | null>([[null, baseFolderId]]);

    for (const folder of parentsFirst(library.folders)) {
      const parent = folderIds.get(folder.parentId) ?? baseFolderId;
      const isDirectChild = !rootFolder && parent === parentFolderId;
      const name = isDirectChild ? claimUniqueName(folder.name, takenFolderNames) : folder.name;
      const created = await workspace.createFolder({ name, parentId: parent });
      folderIds.set(folder.id, created.id);
      if (parent === baseFolderId) {
        if (!rootFolder) createdTopFolderIds.push(created.id);
        createdFolders.push(created);
      }
    }

    const addDocument = async (document: DocumentMeta) => {
      const path = contentPath(document.id);
      if (!isSafeArchivePath(path, limits.maxPathChars)) {
        throw new ArchiveError('This file contains an invalid document id.');
      }
      if (!zip.has(path)) {
        throw new Error(`The archive has no ${path}.`);
      }
      const rawJson = parseJsonSafely(
        strFromU8(zip.readEntry(path, limits.maxJsonBytes)),
        limits.maxJsonDepth,
      );
      const content = validateDocumentContent(rawJson, limits);
      const sceneAssetIds = collectSceneAssetIds(content.scene);
      const referenced = referencedAssetIds({ assetId: document.assetId, sceneAssetIds });
      const expectedKinds = classifyAssetKinds(document, content);

      // Validate every present attachment BEFORE writing anything into the user's AssetStore.
      const toStore: VerifiedAsset[] = [];
      const missingIds = new Set<string>();
      let refusal: ArchiveError | null = null;
      for (const fileId of referenced) {
        if (newFileIds.has(fileId)) continue;
        const entry = files.get(fileId);
        if (!entry || !zip.has(entry.path)) {
          missingIds.add(fileId);
          continue;
        }
        try {
          const bytes = zip.readEntry(entry.path, limits.maxFileBytes);
          const expectedKind = expectedKinds.get(fileId) ?? 'image';
          const mimeType = validateAssetBytes(bytes, expectedKind, entry.contentType);
          if (expectedKind === 'pdf' && verifyPdf) {
            await verifyPdf(new Blob([bytes], { type: mimeType })).catch((cause: unknown) => {
              throw new ArchiveError('A PDF in this file is invalid or damaged.', { cause });
            });
          }
          toStore.push({ originalId: fileId, bytes, mimeType });
        } catch (error) {
          if (!(error instanceof ArchiveError)) throw error;
          console.error('A file in the archive was refused', error);
          missingIds.add(fileId);
          refusal ??= error;
        }
      }
      // Like a missing file, a refused one is no reason to give up the writing around it.
      if (refusal && !hasWriting(content)) throw refusal;

      const newIds = new Map<string, string>();
      for (const item of toStore) {
        const storedId = await assets.put(new Blob([item.bytes], { type: item.mimeType }), {
          contentType: item.mimeType,
        });
        newFileIds.set(item.originalId, storedId);
      }
      for (const fileId of referenced) {
        const storedId = newFileIds.get(fileId);
        if (storedId) {
          newIds.set(fileId, storedId);
        } else {
          // Never keep an untrusted id from a stranger's archive: mint a fresh unstored id.
          newIds.set(fileId, crypto.randomUUID());
          if (!incomplete.includes(document.title)) incomplete.push(document.title);
        }
      }
      if (missingIds.size > 0 && !incomplete.includes(document.title)) {
        incomplete.push(document.title);
      }

      const targetFolderId = folderIds.get(document.folderId) ?? baseFolderId;
      const isDirectChild = !rootFolder && targetFolderId === parentFolderId;
      const title = isDirectChild
        ? claimUniqueName(document.title, takenDocTitles)
        : document.title;
      const created = await workspace.createDocument({
        kind: document.kind === 'pdf' ? 'pdf' : 'draft',
        title,
        pageCount: validPageCount(document.pageCount),
        folderId: targetFolderId,
        assetId: document.assetId === undefined ? undefined : newIds.get(document.assetId),
        content: withNewFiles(content, newIds),
      });
      createdDocuments.push(created);
      if (!rootFolder && targetFolderId === parentFolderId) {
        createdTopDocumentIds.push(created.id);
      }
    };

    for (const [index, document] of library.documents.entries()) {
      onProgress(index, library.documents.length);
      try {
        await addDocument(document);
      } catch (error) {
        console.error('A document could not be opened from the archive', error);
        if (error instanceof ArchiveError && !firstArchiveError) firstArchiveError = error;
        failed.push(document.title);
      }
    }

    const opened = createdDocuments.length;
    if (opened === 0) {
      throw (
        firstArchiveError ?? new ArchiveError('None of the documents in this file could be opened.')
      );
    }
    return {
      opened,
      documents: createdDocuments,
      folders: createdFolders,
      failed,
      incomplete,
    };
  } catch (error) {
    // Roll back everything created during a failed open so nothing is left behind.
    for (const id of createdTopFolderIds) await workspace.deleteFolder(id).catch(() => {});
    for (const id of createdTopDocumentIds) await workspace.deleteDocument(id).catch(() => {});
    throw error;
  }
}

function readLibrary(zip: SafeZip, limits: ArchiveLimits): ArchivedLibrary {
  if (!zip.has(LIBRARY_PATH)) {
    throw new ArchiveError('This file is not a download or shared file from InnKI.');
  }
  let parsed: unknown;
  try {
    parsed = parseJsonSafely(
      strFromU8(zip.readEntry(LIBRARY_PATH, limits.maxJsonBytes)),
      limits.maxJsonDepth,
    );
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('This file is not a valid InnKI file.', { cause: error });
  }
  if (!isPlainObject(parsed)) {
    throw new ArchiveError('This file is not a valid InnKI file.');
  }

  const library = parsed as Partial<ArchivedLibrary>;
  if (library.format !== undefined && library.format !== 'innki') {
    throw new ArchiveError('This file is not a valid InnKI file.');
  }
  const version = Number(library.version);
  if (!Number.isFinite(version) || version < 1) {
    throw new ArchiveError('This file is not a valid InnKI file.');
  }
  if (version > FORMAT_VERSION) {
    throw new ArchiveError('This file is from a newer version of InnKI. Reload the app first.');
  }

  const rawFolders = Array.isArray(library.folders) ? library.folders : [];
  const rawDocuments = Array.isArray(library.documents) ? library.documents : [];
  if (rawFolders.length > limits.maxFolders) {
    throw new ArchiveError('This file has too many folders to open.');
  }
  if (rawDocuments.length > limits.maxDocuments) {
    throw new ArchiveError('This file has too many documents to open.');
  }

  const folders = validateFolders(rawFolders, limits);
  const documents = validateDocuments(rawDocuments, limits);
  const files = validateFiles(library.files, limits);

  return { format: 'innki', version: FORMAT_VERSION, folders, documents, files };
}

function validateFolders(raw: unknown[], limits: ArchiveLimits): FolderRecord[] {
  const byId = new Map<string, FolderRecord>();
  const now = new Date().toISOString();
  for (const item of raw) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      continue;
    }
    if (byId.has(item.id)) continue;
    byId.set(item.id, {
      id: item.id,
      parentId: typeof item.parentId === 'string' ? item.parentId : null,
      name: sanitizeName(item.name, limits.maxNameChars),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
    });
  }

  // Verify there are no cycles and nesting stays within `maxFolderDepth`.
  for (const folder of byId.values()) {
    if (folder.parentId !== null && !byId.has(folder.parentId)) {
      folder.parentId = null;
    }
    let depth = 1;
    let current = folder.parentId;
    const seen = new Set<string>([folder.id]);
    while (current !== null) {
      if (seen.has(current)) {
        throw new ArchiveError('This file has invalid folders and cannot be opened.');
      }
      seen.add(current);
      depth += 1;
      if (depth > limits.maxFolderDepth) {
        throw new ArchiveError('This file has folders nested too deeply to open.');
      }
      current = byId.get(current)?.parentId ?? null;
    }
  }

  return [...byId.values()];
}

function validateDocuments(raw: unknown[], limits: ArchiveLimits): DocumentMeta[] {
  const now = new Date().toISOString();
  const documents: DocumentMeta[] = [];
  for (const item of raw) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.title !== 'string') {
      continue;
    }
    if (!isSafeArchivePath(contentPath(item.id), limits.maxPathChars)) {
      throw new ArchiveError('This file contains an invalid path and cannot be opened.');
    }
    documents.push({
      id: item.id,
      folderId: typeof item.folderId === 'string' ? item.folderId : null,
      kind: item.kind === 'pdf' ? 'pdf' : 'draft',
      title: sanitizeName(item.title, limits.maxNameChars),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
      assetId: typeof item.assetId === 'string' ? item.assetId : undefined,
      pageCount: validPageCount(item.pageCount),
    });
  }
  return documents;
}

function validateFiles(raw: unknown, limits: ArchiveLimits): ArchivedFile[] {
  if (!Array.isArray(raw)) return [];
  const files: ArchivedFile[] = [];
  for (const item of raw) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.path !== 'string') {
      continue;
    }
    if (!item.path.startsWith('files/') || !isSafeArchivePath(item.path, limits.maxPathChars)) {
      throw new ArchiveError('This file contains an invalid attachment path and cannot be opened.');
    }
    files.push({
      id: item.id,
      path: item.path,
      contentType: typeof item.contentType === 'string' ? item.contentType : '',
    });
  }
  return files;
}

function validateDocumentContent(value: unknown, limits: ArchiveLimits): DocumentContent {
  if (!isPlainObject(value) || !isPlainObject(value.scene)) {
    throw new ArchiveError('A document in this file is damaged and cannot be opened.');
  }

  const rawScene = value.scene;
  const rawElements = isPlainObject(rawScene.elements) ? rawScene.elements : {};
  const elementEntries = Object.entries(rawElements);
  if (elementEntries.length > limits.maxElementsPerDocument) {
    throw new ArchiveError('A document in this file has too many items to open.');
  }

  let totalStrokePoints = 0;
  for (const [, element] of elementEntries) {
    if (!isPlainObject(element) || element.type !== 'stroke') continue;
    if (!Array.isArray(element.points)) continue;
    const pointsCount = element.points.length / 3;
    if (pointsCount > limits.maxPointsPerStroke) {
      throw new ArchiveError('A document in this file has too many stroke points to open.');
    }
    totalStrokePoints += pointsCount;
    if (totalStrokePoints > limits.maxTotalStrokePoints) {
      throw new ArchiveError('A document in this file has too many stroke points to open.');
    }
  }

  const rawThread = Array.isArray(value.thread) ? value.thread : [];
  if (rawThread.length > limits.maxThreadMessages) {
    throw new ArchiveError('A document in this file has too many conversation messages to open.');
  }
  for (const message of rawThread) {
    if (isPlainObject(message) && typeof message.text === 'string') {
      if (message.text.length > limits.maxMessageChars) {
        throw new ArchiveError('A conversation message in this file is too large to open.');
      }
    }
  }

  return readContent(value as Partial<DocumentContent>);
}

/** Whether there is anything in the document apart from its files. */
function hasWriting({ scene, thread }: DocumentContent): boolean {
  return thread.length > 0 || Object.values(scene.elements).some((item) => !('assetId' in item));
}

/** Classifies each referenced asset id by how the document uses it (PDF vs image). */
function classifyAssetKinds(
  document: DocumentMeta,
  content: DocumentContent,
): Map<string, 'pdf' | 'image'> {
  const kinds = new Map<string, 'pdf' | 'image'>();
  const mark = (assetId: string, kind: 'pdf' | 'image') => {
    const existing = kinds.get(assetId);
    if (existing && existing !== kind) {
      throw new ArchiveError('A file inside this archive is used with conflicting types.');
    }
    kinds.set(assetId, kind);
  };
  if (document.assetId !== undefined) mark(document.assetId, 'pdf');
  for (const element of Object.values(content.scene.elements)) {
    if (element.type === 'pdf-page') mark(element.assetId, 'pdf');
    else if (element.type === 'image') mark(element.assetId, 'image');
  }
  return kinds;
}

/** The valid parts of a stored content. Strips `saves` and any unknown properties. */
export function readContent(value: Partial<DocumentContent> | null): DocumentContent {
  return {
    scene: readScene(value?.scene),
    camera: isCamera(value?.camera)
      ? { x: value.camera.x, y: value.camera.y, zoom: value.camera.zoom }
      : null,
    thread: Array.isArray(value?.thread) ? value.thread.filter(isMessage).map(copyMessage) : [],
  };
}

function isCamera(value: unknown): value is Camera {
  if (!isPlainObject(value)) return false;
  const { x, y, zoom } = value;
  return (
    typeof x === 'number' &&
    typeof y === 'number' &&
    typeof zoom === 'number' &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(zoom) &&
    zoom > 0
  );
}

function isMessage(value: unknown): value is StoredChatMessage {
  if (!isPlainObject(value)) return false;
  const { id, role, text, createdAt, threadId } = value;
  return (
    typeof id === 'string' &&
    (role === 'user' || role === 'assistant') &&
    typeof text === 'string' &&
    typeof createdAt === 'string' &&
    (threadId === undefined || typeof threadId === 'string')
  );
}

function copyMessage({
  id,
  role,
  text,
  createdAt,
  threadId,
}: StoredChatMessage): StoredChatMessage {
  return threadId !== undefined
    ? { id, role, text, createdAt, threadId }
    : { id, role, text, createdAt };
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

function parseJsonSafely(text: string, maxDepth: number): unknown {
  checkJsonDepth(text, maxDepth);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ArchiveError('This file is damaged and cannot be opened.', { cause: error });
  }
}

/** Rejects pathological JSON nesting before JSON.parse allocates deep object graphs. */
function checkJsonDepth(text: string, maxDepth: number): void {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth += 1;
      if (depth > maxDepth) {
        throw new ArchiveError('This file is nested too deeply and cannot be opened.');
      }
    } else if (ch === '}' || ch === ']') {
      depth -= 1;
    }
  }
}

// oxlint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

function sanitizeName(value: string, maxLength: number): string {
  const clean = value.replace(CONTROL_CHARS, '').trim().slice(0, maxLength);
  return clean || 'Untitled';
}

function validPageCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

function claimUniqueName(base: string, taken: Set<string>): string {
  let candidate = base;
  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${base} ${suffix}`;
  }
  taken.add(candidate);
  return candidate;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
