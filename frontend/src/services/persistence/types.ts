import type { ChatTurn } from '@/features/ai/protocol';
import type { Camera, SceneData } from '@/features/canvas/model/types';

export type DocumentKind = 'draft' | 'pdf';

export interface FolderRecord {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentMeta {
  id: string;
  folderId: string | null;
  kind: DocumentKind;
  title: string;
  createdAt: string;
  updatedAt: string;

  assetId?: string;
  pageCount?: number;
}

export interface StoredChatMessage extends ChatTurn {
  id: string;
  createdAt: string;

  threadId?: string;
}

export interface SaveMark {
  page: string;
  count: number;
}

export interface DocumentContent {
  scene: SceneData;

  camera: Camera | null;

  thread: StoredChatMessage[];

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

  accountId?: string;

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

export interface AssetStore {
  put(file: Blob, options: { contentType: string; id?: string }): Promise<string>;
  get(assetId: string): Promise<Blob>;
  delete(assetId: string): Promise<void>;
}

export type VersionReason = 'open' | 'auto' | 'before-restore' | 'before-ai';

export interface NewVersion {
  documentId: string;
  reason: VersionReason;
  scene: SceneData;
}

export interface DocumentVersionMeta {
  id: string;
  documentId: string;
  reason: VersionReason;

  sceneHash: string;
  savedAt: string;
}

export interface DocumentVersion extends DocumentVersionMeta {
  scene: SceneData;
}

export interface DeletedFolder {
  id: string;

  rootFolderId: string;
  name: string;
  deletedAt: string;
}

export interface DeletedDocument {
  id: string;
  folderId: string | null;

  rootFolderId: string | null;
  kind: DocumentKind;
  title: string;
  deletedAt: string;
}

export interface DeletedItems {
  folders: DeletedFolder[];
  documents: DeletedDocument[];
}

export interface VersionRepository {
  listVersions(documentId: string): Promise<DocumentVersionMeta[]>;
  loadVersion(versionId: string): Promise<DocumentVersion>;

  saveVersion(version: NewVersion, pause?: () => Promise<void>): Promise<void>;
  deleteVersion(versionId: string): Promise<void>;
  deleteDocumentVersions(documentId: string): Promise<void>;
}

export interface TrashRepository {
  listDeleted(): Promise<DeletedItems>;

  trashDocument(id: string): Promise<void>;

  trashFolder(id: string): Promise<void>;

  restoreDeleted(id: string): Promise<string[]>;

  purgeDeleted(id: string): Promise<void>;
  emptyDeleted(): Promise<void>;

  purgeExpired(): Promise<void>;
}

export type HistoryRepository = VersionRepository & TrashRepository;

export type StudyPlanId = 'pomodoro' | 'deep-work' | 'on-and-off' | 'freestyle';

export interface StudyGoal {
  text: string;

  isReached: boolean | null;
  note: string;
}

export interface StudySession {
  id: string;

  notebookId: string | null;
  title: string;
  plan: StudyPlanId;
  startsAt: string;

  plannedMinutes: number | null;
  goals: StudyGoal[];
  studiedSeconds: number;

  reviewedAt: string | null;
}

export type StudySessionPatch = Partial<Omit<StudySession, 'id' | 'studiedSeconds'>>;

export type StudyBreakKind = 'planned' | 'mid-session' | 'standalone';

export interface StudyBreak {
  id: string;

  sessionId: string | null;

  notebookId: string | null;
  kind: StudyBreakKind;
  startsAt: string;

  targetSeconds: number | null;
  durationSeconds: number;
}

export interface StudyRepository {
  listSessions(): Promise<StudySession[]>;

  addSession(session: StudySession): Promise<void>;
  updateSession(id: string, patch: StudySessionPatch): Promise<void>;

  recordStudied(id: string, seconds: number): Promise<void>;
  deleteSession(id: string): Promise<void>;
  listBreaks(): Promise<StudyBreak[]>;

  addBreak(studyBreak: StudyBreak): Promise<void>;

  recordBreak(id: string, seconds: number): Promise<void>;
  updateBreakTarget?(id: string, targetSeconds: number | null): Promise<void>;
  deleteBreak(id: string): Promise<void>;
}

export interface Repositories {
  workspace: WorkspaceRepository;
  assets: AssetStore;
  history: HistoryRepository;
  study: StudyRepository;

  mode: 'local' | 'cloud';

  accountId?: string;
}
