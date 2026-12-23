/**
 * Chooses which folders and documents go into an archive and strips internal fields that never
 * belong in a shared file (parent folders outside the selection, save marks, account ids, extra
 * fields from storage). Pure.
 */
import { readScene } from '@/features/canvas';
import {
  subtreeIds,
  type DocumentContent,
  type DocumentMeta,
  type FolderRecord,
  type StoredChatMessage,
} from '@/services/persistence';

export interface ArchiveSelection {
  /** Documents to include directly at the archive's top level (unless already in a selected folder). */
  documentIds?: readonly string[];
  /** Folders to include at the archive's top level, with all subfolders and documents inside them. */
  folderIds?: readonly string[];
}

export interface SelectedItems {
  folders: FolderRecord[];
  documents: DocumentMeta[];
}

/**
 * Picks the selected folders and documents. When `selection` is omitted, picks everything.
 * Top-level selected folders get `parentId: null`, and standalone selected documents get
 * `folderId: null`, so unselected ancestor folders never leak.
 */
export function selectForArchive(
  allFolders: readonly FolderRecord[],
  allDocuments: readonly DocumentMeta[],
  selection?: ArchiveSelection,
): SelectedItems {
  if (!selection) {
    return {
      folders: allFolders.map(cleanFolder),
      documents: allDocuments.map(cleanDocument),
    };
  }

  const wantedFolders = new Set(selection.folderIds ?? []);
  const wantedDocuments = new Set(selection.documentIds ?? []);
  const parentById = new Map(allFolders.map(({ id, parentId }) => [id, parentId]));

  // Only topmost selected folders become archive roots; nested selected folders keep their parent.
  const rootFolderIds = [...wantedFolders].filter((id) => {
    let parent = parentById.get(id) ?? null;
    const seen = new Set<string>([id]);
    while (parent !== null && !seen.has(parent)) {
      if (wantedFolders.has(parent)) return false;
      seen.add(parent);
      parent = parentById.get(parent) ?? null;
    }
    return parentById.has(id);
  });

  const includedFolderIds = new Set<string>();
  const rootSet = new Set(rootFolderIds);
  for (const rootId of rootFolderIds) {
    for (const id of subtreeIds([...allFolders], rootId)) includedFolderIds.add(id);
  }

  const folders = allFolders
    .filter(({ id }) => includedFolderIds.has(id))
    .map((folder) => cleanFolder(rootSet.has(folder.id) ? { ...folder, parentId: null } : folder));

  const documents = allDocuments.flatMap((document) => {
    if (document.folderId !== null && includedFolderIds.has(document.folderId)) {
      return [cleanDocument(document)];
    }
    if (wantedDocuments.has(document.id)) {
      return [cleanDocument({ ...document, folderId: null })];
    }
    return [];
  });

  return { folders, documents };
}

/** Explicitly picks only the persistence contract fields of a folder (never owner_id, etc.). */
export function cleanFolder(folder: FolderRecord): FolderRecord {
  return {
    id: folder.id,
    parentId: folder.parentId,
    name: folder.name,
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
  };
}

/** Explicitly picks only the persistence contract fields of a document (never accountId, etc.). */
export function cleanDocument(document: DocumentMeta): DocumentMeta {
  const clean: DocumentMeta = {
    id: document.id,
    folderId: document.folderId,
    kind: document.kind === 'pdf' ? 'pdf' : 'draft',
    title: document.title,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
  if (document.assetId !== undefined) clean.assetId = document.assetId;
  if (document.pageCount !== undefined) clean.pageCount = document.pageCount;
  return clean;
}

/**
 * Strips internal sync metadata (`saves`) and unknown properties from document content, and
 * optionally replaces every `assetId` with a fresh clean id.
 */
export function sanitizeContent(
  content: DocumentContent,
  mapAssetId?: (assetId: string) => string,
): DocumentContent {
  const scene = readScene(content.scene);
  const elements = mapAssetId
    ? Object.fromEntries(
        Object.entries(scene.elements).map(([id, element]) => [
          id,
          'assetId' in element ? { ...element, assetId: mapAssetId(element.assetId) } : element,
        ]),
      )
    : scene.elements;
  const camera =
    content.camera &&
    Number.isFinite(content.camera.x) &&
    Number.isFinite(content.camera.y) &&
    Number.isFinite(content.camera.zoom) &&
    content.camera.zoom > 0
      ? { x: content.camera.x, y: content.camera.y, zoom: content.camera.zoom }
      : null;
  const thread = (content.thread ?? []).map(cleanMessage);
  return { scene: { ...scene, elements }, camera, thread };
}

function cleanMessage(message: StoredChatMessage): StoredChatMessage {
  const clean: StoredChatMessage = {
    id: message.id,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    text: message.text,
    createdAt: message.createdAt,
  };
  if (message.threadId !== undefined) clean.threadId = message.threadId;
  return clean;
}
