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

/** Why an earlier state of a canvas was kept. */
export type VersionReason = 'open' | 'auto' | 'before-restore' | 'before-ai';

export interface NewVersion {
  documentId: string;
  reason: VersionReason;
  scene: SceneData;
}

/** Everything needed to list an earlier version, without loading its scene. */
export interface DocumentVersionMeta {
  id: string;
  documentId: string;
  reason: VersionReason;
  /** The same for equal canvas states. See lib/sceneHash.ts. */
  sceneHash: string;
  savedAt: string;
}

export interface DocumentVersion extends DocumentVersionMeta {
  scene: SceneData;
}

/** A folder in Recently deleted. */
export interface DeletedFolder {
  id: string;
  /** The folder that the user deleted: this one, or one that it was in. */
  rootFolderId: string;
  name: string;
  deletedAt: string;
}

/** A document in Recently deleted, without its content. */
export interface DeletedDocument {
  id: string;
  folderId: string | null;
  /** The folder that the user deleted. Null if it was the document itself. */
  rootFolderId: string | null;
  kind: DocumentKind;
  title: string;
  deletedAt: string;
}

export interface DeletedItems {
  folders: DeletedFolder[];
  documents: DeletedDocument[];
}

/** Earlier states of documents, kept for 30 days along with the files they need. */
export interface VersionRepository {
  /** Newest first. */
  listVersions(documentId: string): Promise<DocumentVersionMeta[]>;
  loadVersion(versionId: string): Promise<DocumentVersion>;
  /**
   * Keeps a state of the canvas if it is worth it, and thins out older ones (lib/versionRules.ts).
   * Reading a large scene takes a while. `pause` is awaited between short pieces of that work, and once
   * more before the scene is stored.
   */
  saveVersion(version: NewVersion, pause?: () => Promise<void>): Promise<void>;
  deleteVersion(versionId: string): Promise<void>;
  deleteDocumentVersions(documentId: string): Promise<void>;
}

/** Recently deleted: documents and folders, kept for 30 days along with the files they need. */
export interface TrashRepository {
  listDeleted(): Promise<DeletedItems>;
  /** Moves a document to Recently deleted. If there is no room for it, nothing changes. */
  trashDocument(id: string): Promise<void>;
  /** The same for a folder with everything in it. */
  trashFolder(id: string): Promise<void>;
  /**
   * Puts a document or a deleted folder back, on the top level if the folder it was in is gone. Returns
   * the ids of the documents. If one is taken again, its document gets a new one.
   */
  restoreDeleted(id: string): Promise<string[]>;
  /** Deletes a document or a deleted folder for good, along with the versions. */
  purgeDeleted(id: string): Promise<void>;
  emptyDeleted(): Promise<void>;
  /** Clears away what is older than 30 days, versions included. Call it when the app starts. */
  purgeExpired(): Promise<void>;
}

/** Where these cannot be stored, all methods reject with `unavailable`. */
export type HistoryRepository = VersionRepository & TrashRepository;

/** How a study session is divided into work and breaks. See features/study/model/plans.ts. */
export type StudyPlanId = 'pomodoro' | 'deep-work' | 'on-and-off' | 'freestyle';

/** What a session should lead to. The answer comes after the session. */
export interface StudyGoal {
  text: string;
  /** Null until the user has answered. */
  isReached: boolean | null;
  note: string;
}

/** Time to study: booked in advance, or measured by a timer that somebody just started. */
export interface StudySession {
  id: string;
  /** The top-level folder it was for. It can be gone by now. Null when it was for none. */
  notebookId: string | null;
  title: string;
  plan: StudyPlanId;
  startsAt: string;
  /** Null when it was not booked. */
  plannedMinutes: number | null;
  goals: StudyGoal[];
  studiedSeconds: number;
  /** When the user said how it went. */
  reviewedAt: string | null;
}

export type StudySessionPatch = Partial<Omit<StudySession, 'id' | 'studiedSeconds'>>;

/** How a break started. */
export type StudyBreakKind = 'planned' | 'mid-session' | 'standalone';

/** A break counted upward by the user, either between rounds, mid-session, or standalone. */
export interface StudyBreak {
  id: string;
  /** The study session it belonged to. Null for standalone breaks. */
  sessionId: string | null;
  /** The notebook open when the break began, if any. */
  notebookId: string | null;
  kind: StudyBreakKind;
  startsAt: string;
  /** Planned target length in seconds (used for half-break beeps). Null if unset. */
  targetSeconds: number | null;
  durationSeconds: number;
}

export interface StudyRepository {
  listSessions(): Promise<StudySession[]>;
  /** Does nothing if there is a session with this id already. */
  addSession(session: StudySession): Promise<void>;
  updateSession(id: string, patch: StudySessionPatch): Promise<void>;
  /** The time in total. A smaller number than the stored one is ignored: another device counted more. */
  recordStudied(id: string, seconds: number): Promise<void>;
  deleteSession(id: string): Promise<void>;
  listBreaks(): Promise<StudyBreak[]>;
  /** Does nothing if there is a break with this id already. */
  addBreak(studyBreak: StudyBreak): Promise<void>;
  /** The total break duration. A smaller number than the stored one is ignored. */
  recordBreak(id: string, seconds: number): Promise<void>;
  updateBreakTarget?(id: string, targetSeconds: number | null): Promise<void>;
  deleteBreak(id: string): Promise<void>;
}

export interface Repositories {
  workspace: WorkspaceRepository;
  assets: AssetStore;
  history: HistoryRepository;
  study: StudyRepository;
  /** "local" for guests (IndexedDB), "cloud" for signed-in users (Supabase). */
  mode: 'local' | 'cloud';
  /** The user whose account it is. Missing for guests. */
  accountId?: string;
}
