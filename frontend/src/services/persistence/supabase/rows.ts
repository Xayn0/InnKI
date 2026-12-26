import type { SceneData } from '@/features/canvas/model/types';
import type { AssetReferences } from '../lib/assetReferences';
import type {
  CreateDocumentInput,
  DeletedDocument,
  DeletedFolder,
  DocumentContent,
  DocumentKind,
  DocumentMeta,
  DocumentVersionMeta,
  FolderRecord,
  NewVersion,
  StudyBreak,
  StudyBreakKind,
  StudyGoal,
  StudyPlanId,
  StudySession,
  StudySessionPatch,
  VersionReason,
} from '../types';
import type { Json, Tables, TablesInsert, TablesUpdate } from './database.types';

type FolderRow = Tables<'folders'>;
type DocumentRow = Tables<'documents'>;
type VersionRow = Tables<'document_versions'>;
type DeletedFolderRow = Tables<'deleted_folders'>;
type DeletedDocumentRow = Tables<'deleted_documents'>;
type StudyRow = Tables<'study_sessions'>;
type StudyBreakRow = Tables<'study_breaks'>;

export const FOLDER_COLUMNS = 'id, parent_id, name, created_at, updated_at';
export const DOCUMENT_META_COLUMNS =
  'id, folder_id, kind, title, asset_id, page_count, created_at, updated_at';
export const ASSET_REFERENCE_COLUMNS = 'id, folder_id, asset_id, scene_asset_ids';
export const VERSION_META_COLUMNS = 'id, document_id, reason, scene_hash, saved_at';
export const STUDY_COLUMNS =
  'id, notebook_id, title, plan, starts_at, planned_minutes, goals, studied_seconds, reviewed_at';
export const STUDY_BREAK_COLUMNS =
  'id, session_id, notebook_id, kind, starts_at, target_seconds, duration_seconds';
export const DELETED_FOLDER_COLUMNS = 'id, root_folder_id, name, deleted_at';
export const DELETED_DOCUMENT_COLUMNS = 'id, folder_id, root_folder_id, kind, title, deleted_at';

export function toFolder(row: Omit<FolderRow, 'owner_id'>): FolderRecord {
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  };
}

export function toDocumentMeta(
  row: Omit<DocumentRow, 'owner_id' | 'content' | 'scene_asset_ids'>,
): DocumentMeta {
  return {
    id: row.id,
    folderId: row.folder_id,
    kind: row.kind as DocumentKind,
    title: row.title,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
    assetId: row.asset_id ?? undefined,
    pageCount: row.page_count ?? undefined,
  };
}

export function toDocumentInsert(input: CreateDocumentInput): TablesInsert<'documents'> {
  return {
    id: input.id,
    folder_id: input.folderId,
    kind: input.kind,
    title: input.title,
    content: toContentJson(input.content),
    asset_id: input.assetId,
    page_count: input.pageCount,
  };
}

export function toContentJson(content: DocumentContent): NonNullable<Json> {
  return content as unknown as NonNullable<Json>;
}

export function fromContentJson(json: Json): DocumentContent {
  return json as unknown as DocumentContent;
}

export function toAssetReferences(
  row: Pick<DocumentRow, 'asset_id' | 'scene_asset_ids'>,
): AssetReferences {
  return { assetId: row.asset_id ?? undefined, sceneAssetIds: toSceneAssetIds(row) };
}

export function toSceneAssetIds(row: Pick<DocumentRow, 'scene_asset_ids'>): string[] {
  return row.scene_asset_ids as string[];
}

export function toVersionMeta(
  row: Omit<VersionRow, 'owner_id' | 'scene' | 'scene_asset_ids'>,
): DocumentVersionMeta {
  return {
    id: row.id,
    documentId: row.document_id,
    reason: row.reason as VersionReason,
    sceneHash: row.scene_hash,
    savedAt: toIsoUtc(row.saved_at),
  };
}

export function toVersionInsert(
  { documentId, reason, scene }: NewVersion,
  sceneHash: string,
): TablesInsert<'document_versions'> {
  return {
    document_id: documentId,
    reason,
    scene: scene as unknown as NonNullable<Json>,
    scene_hash: sceneHash,
  };
}

export function fromSceneJson(json: Json): SceneData {
  return json as unknown as SceneData;
}

export function toDeletedFolder(
  row: Omit<DeletedFolderRow, 'owner_id' | 'parent_id'>,
): DeletedFolder {
  return {
    id: row.id,
    rootFolderId: row.root_folder_id,
    name: row.name,
    deletedAt: toIsoUtc(row.deleted_at),
  };
}

export function toDeletedDocument(
  row: Pick<
    DeletedDocumentRow,
    'id' | 'folder_id' | 'root_folder_id' | 'kind' | 'title' | 'deleted_at'
  >,
): DeletedDocument {
  return {
    id: row.id,
    folderId: row.folder_id,
    rootFolderId: row.root_folder_id,
    kind: row.kind as DocumentKind,
    title: row.title,
    deletedAt: toIsoUtc(row.deleted_at),
  };
}

export function toStudySession(row: Omit<StudyRow, 'owner_id' | 'created_at'>): StudySession {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    plan: row.plan as StudyPlanId,
    startsAt: toIsoUtc(row.starts_at),
    plannedMinutes: row.planned_minutes,
    goals: row.goals as unknown as StudyGoal[],
    studiedSeconds: row.studied_seconds,
    reviewedAt: row.reviewed_at && toIsoUtc(row.reviewed_at),
  };
}

export function toStudyUpdate(patch: StudySessionPatch): TablesUpdate<'study_sessions'> {
  return {
    notebook_id: patch.notebookId,
    title: patch.title,
    plan: patch.plan,
    starts_at: patch.startsAt,
    planned_minutes: patch.plannedMinutes,
    goals: patch.goals as unknown as NonNullable<Json> | undefined,
    reviewed_at: patch.reviewedAt,
  };
}

export function toStudyBreak(row: Omit<StudyBreakRow, 'owner_id' | 'created_at'>): StudyBreak {
  return {
    id: row.id,
    sessionId: row.session_id,
    notebookId: row.notebook_id,
    kind: row.kind as StudyBreakKind,
    startsAt: toIsoUtc(row.starts_at),
    targetSeconds: row.target_seconds,
    durationSeconds: row.duration_seconds,
  };
}

export function toStudyBreakInsert(
  studyBreak: StudyBreak,
  userId: string,
): TablesInsert<'study_breaks'> {
  return {
    id: studyBreak.id,
    owner_id: userId,
    session_id: studyBreak.sessionId,
    notebook_id: studyBreak.notebookId,
    kind: studyBreak.kind,
    starts_at: studyBreak.startsAt,
    target_seconds: studyBreak.targetSeconds,
    duration_seconds: studyBreak.durationSeconds,
  };
}

function toIsoUtc(timestamp: string): string {
  return new Date(timestamp).toISOString();
}
