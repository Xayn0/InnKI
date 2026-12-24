/**
 * Persistence contract (Repository pattern).
 *
 * The workspace talks only to these interfaces. Two implementations exist:
 *   - Local (IndexedDB): guests. Data stays in this browser, no account needed.
 *   - Supabase (Postgres + Storage, row-level security): signed-in users, synced everywhere.
 * The active implementation is chosen from the auth state (see activeRepositories.ts).
 *
 * Ids are client-generated UUIDs (crypto.randomUUID()), so local drafts keep their identity
 * when they are imported into an account.
 */
import type { ChatTurn } from '@/features/ai/protocol';
import type { Camera, SceneData } from '@/features/canvas/model/types';

export type DocumentKind = 'draft' | 'pdf';

export interface FolderRecord {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: string; // ISO 8601
  updatedAt: string;
}

/** Everything needed to list a document in the explorer, without loading its content. */
export interface DocumentMeta {
  id: string;
  folderId: string | null;
  kind: DocumentKind;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** PDF documents: the original file in the asset store, and its page count. */
  assetId?: string;
  pageCount?: number;
}

/** A message to or from the AI about a document, as persisted. */
export interface StoredChatMessage extends ChatTurn {
  id: string;
  createdAt: string;
  /** The conversation it belongs to. Missing for the first one, which used to be the only one. */
  threadId?: string;
}

/** Says that a document includes the saves of one page up to `count`. See lib/saveMarks.ts. */
export interface SaveMark {
  page: string;
  count: number;
}

/** The heavy part of a document, loaded when it is opened. */
export interface DocumentContent {
  scene: SceneData;
  /** Last camera position, restored on open. Null means "fit content". */
  camera: Camera | null;
  /** The messages of all conversations. Within each of them they are in order. */
  thread: StoredChatMessage[];
  /** The saves it includes. Missing in documents that an earlier version saved last. */
  saves?: SaveMark[];
}

export interface CreateDocumentInput {
  id?: string;
  kind: DocumentKind;
  title: string;
  folderId: string | null;
  content: DocumentContent;
  assetId?: string;
  pageCount?: number;
  /**
   * For a guest document that holds unsaved work of an account: the id of that account. Nobody else is
   * ever offered the document. Accounts themselves do not store it.
   */
  accountId?: string;
  /** The document that this one is a copy of. It then belongs to the same account, see `accountId`. */
  copyOf?: string;
}

export interface WorkspaceRepository {
  listFolders(): Promise<FolderRecord[]>;
  createFolder(input: {
    id?: string;
    name: string;
    parentId: string | null;
  }): Promise<FolderRecord>;
  updateFolder(id: string, patch: { name?: string; parentId?: string | null }): Promise<void>;
  /** Deletes the folder, its subfolders and every document inside them. */
  deleteFolder(id: string): Promise<void>;

  listDocuments(): Promise<DocumentMeta[]>;
  createDocument(input: CreateDocumentInput): Promise<DocumentMeta>;
  updateDocumentMeta(
    id: string,
    patch: { title?: string; folderId?: string | null },
  ): Promise<void>;
  loadContent(id: string): Promise<DocumentContent>;
  saveContent(id: string, content: DocumentContent): Promise<void>;
  deleteDocument(id: string): Promise<void>;
}

/** Binary files (PDFs, pasted images), referenced from documents by assetId. */
export interface AssetStore {
  put(file: Blob, options: { contentType: string; id?: string }): Promise<string>;
  get(assetId: string): Promise<Blob>;
  delete(assetId: string): Promise<void>;
}

/** Why an earlier canvas state was kept. */
export type VersionReason = 'open' | 'auto' | 'before-restore';

/** Metadata of one stored version of a document, without its scene payload. */
export interface DocumentVersionMeta {
  id: string;
  documentId: string;
  savedAt: string; // ISO 8601 UTC
  reason: VersionReason;
  sceneHash: string;
}

/** One stored earlier canvas state of a document. */
export interface DocumentVersion extends DocumentVersionMeta {
  scene: SceneData;
}

/** A folder waiting in "Recently deleted". */
export interface DeletedFolderRecord {
  id: string;
  parentId: string | null;
  /** Top-most folder of the deleted subtree. Equals `id` for the root itself. */
  rootFolderId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
}

/** Metadata of a document waiting in "Recently deleted", without its content payload. */
export interface DeletedDocumentMeta {
  id: string;
  folderId: string | null;
  /** Set when deleted as part of a folder; null when deleted on its own. */
  rootFolderId: string | null;
  kind: DocumentKind;
  title: string;
  assetId?: string;
  pageCount?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
}

/** Full record of a deleted document, including its scene, camera and AI conversations. */
export interface DeletedDocumentRecord extends DeletedDocumentMeta {
  content: DocumentContent;
}

export interface DeletedItems {
  folders: DeletedFolderRecord[];
  documents: DeletedDocumentMeta[];
}

/**
 * Version history and Recently deleted (Repository pattern).
 * Kept apart from WorkspaceRepository so history failures never delay or break document saves,
 * and so guests can store it in a separate IndexedDB database without blocking version 1.0 tabs.
 */
export interface HistoryRepository {
  listVersions(documentId: string): Promise<DocumentVersionMeta[]>;
  loadVersion(versionId: string): Promise<DocumentVersion>;
  /**
   * Stores an earlier canvas state unless an identical state is already kept for this document,
   * and thins out older versions. Returns null when skipped as a duplicate or throttled.
   */
  saveVersion(input: {
    documentId: string;
    reason: VersionReason;
    scene: SceneData;
  }): Promise<DocumentVersionMeta | null>;
  deleteVersion(versionId: string): Promise<void>;
  deleteDocumentVersions(documentId: string): Promise<void>;

  listDeleted(): Promise<DeletedItems>;
  loadDeletedDocument(id: string): Promise<DeletedDocumentRecord>;
  /** Moves a live document to "Recently deleted" and removes it from the workspace. */
  trashDocument(id: string): Promise<void>;
  /** Moves a live folder subtree and all documents inside to "Recently deleted". Returns deleted doc ids. */
  trashFolder(id: string): Promise<string[]>;
  /** Restores a deleted document to its folder, or to the top level if that folder is gone. */
  restoreDocument(id: string): Promise<DocumentMeta>;
  /** Restores a deleted folder subtree and all documents inside it. */
  restoreFolder(
    rootFolderId: string,
  ): Promise<{ folders: FolderRecord[]; documents: DocumentMeta[] }>;
  purgeDeletedDocument(id: string): Promise<void>;
  purgeDeletedFolder(rootFolderId: string): Promise<void>;
  emptyDeleted(): Promise<void>;
  /** Removes expired versions and deleted items (> 30 days) and discards unused files. */
  purgeExpired(): Promise<void>;
}

export interface Repositories {
  workspace: WorkspaceRepository;
  assets: AssetStore;
  history: HistoryRepository;
  /** "local" for guests (IndexedDB), "cloud" for signed-in users (Supabase). */
  mode: 'local' | 'cloud';
  /** The user whose account it is. Missing for guests. */
  accountId?: string;
}
