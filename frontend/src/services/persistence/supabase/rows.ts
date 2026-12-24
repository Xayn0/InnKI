/** Mapping between database rows (snake_case) and the persistence contract. */
import type { SceneData } from '@/features/canvas/model/types';
import type { AssetReferences } from '../lib/assetReferences';
import type {
  CreateDocumentInput,
  DeletedDocumentMeta,
  DeletedDocumentRecord,
  DeletedFolderRecord,
  DocumentContent,
  DocumentKind,
  DocumentMeta,
  DocumentVersion,
  DocumentVersionMeta,
  FolderRecord,
  VersionReason,
} from '../types';
import type { Json, Tables, TablesInsert } from './database.types';

type FolderRow = Tables<'folders'>;
type DocumentRow = Tables<'documents'>;
type VersionRow = Tables<'document_versions'>;
type DeletedFolderRow = Tables<'deleted_folders'>;
type DeletedDocumentRow = Tables<'deleted_documents'>;

export const FOLDER_COLUMNS = 'id, parent_id, name, created_at, updated_at';
export const DOCUMENT_META_COLUMNS =
  'id, folder_id, kind, title, asset_id, page_count, created_at, updated_at';
export const DOCUMENT_FULL_COLUMNS = `${DOCUMENT_META_COLUMNS}, content`;
export const ASSET_REFERENCE_COLUMNS = 'id, folder_id, asset_id, scene_asset_ids';
export const VERSION_META_COLUMNS = 'id, document_id, saved_at, reason, scene_hash';
export const VERSION_FULL_COLUMNS = `${VERSION_META_COLUMNS}, scene`;
export const VERSION_ASSET_COLUMNS = 'id, document_id, saved_at, scene_asset_ids';
export const DELETED_FOLDER_COLUMNS =
  'id, parent_id, root_folder_id, name, created_at, updated_at, deleted_at';
export const DELETED_DOCUMENT_META_COLUMNS =
  'id, folder_id, root_folder_id, kind, title, asset_id, page_count, created_at, updated_at, deleted_at';
export const DELETED_DOCUMENT_FULL_COLUMNS = `${DELETED_DOCUMENT_META_COLUMNS}, content`;
export const DELETED_DOCUMENT_ASSET_COLUMNS =
  'id, root_folder_id, asset_id, scene_asset_ids, deleted_at';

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
    kind: row.kind as DocumentKind, // Guaranteed by a check constraint.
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

/** DocumentContent is plain JSON by contract, which TypeScript cannot see for interfaces. */
export function toContentJson(content: DocumentContent): NonNullable<Json> {
  return content as unknown as NonNullable<Json>;
}

/** Only this app writes the column, and only its owner can: it holds what we stored. */
export function fromContentJson(json: Json): DocumentContent {
  return json as unknown as DocumentContent;
}

export function toAssetReferences(
  row: Pick<DocumentRow, 'asset_id' | 'scene_asset_ids'>,
): AssetReferences {
  return {
    assetId: row.asset_id ?? undefined,
    sceneAssetIds: Array.isArray(row.scene_asset_ids) ? (row.scene_asset_ids as string[]) : [],
  };
}

export function toSceneAssetReferences(row: Pick<VersionRow, 'scene_asset_ids'>): AssetReferences {
  return {
    sceneAssetIds: Array.isArray(row.scene_asset_ids) ? (row.scene_asset_ids as string[]) : [],
  };
}

export function toSceneJson(scene: SceneData): NonNullable<Json> {
  return scene as unknown as NonNullable<Json>;
}

export function fromSceneJson(json: Json): SceneData {
  return json as unknown as SceneData;
}

export function toVersionMeta(
  row: Pick<VersionRow, 'id' | 'document_id' | 'saved_at' | 'reason' | 'scene_hash'>,
): DocumentVersionMeta {
  return {
    id: row.id,
    documentId: row.document_id,
    savedAt: toIsoUtc(row.saved_at),
    reason: row.reason as VersionReason,
    sceneHash: row.scene_hash,
  };
}

export function toVersion(
  row: Pick<VersionRow, 'id' | 'document_id' | 'saved_at' | 'reason' | 'scene_hash' | 'scene'>,
): DocumentVersion {
  return {
    ...toVersionMeta(row),
    scene: fromSceneJson(row.scene),
  };
}

export function toDeletedFolder(row: Omit<DeletedFolderRow, 'owner_id'>): DeletedFolderRecord {
  return {
    id: row.id,
    parentId: row.parent_id,
    rootFolderId: row.root_folder_id,
    name: row.name,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
    deletedAt: toIsoUtc(row.deleted_at),
  };
}

export function toDeletedDocumentMeta(
  row: Omit<DeletedDocumentRow, 'owner_id' | 'content' | 'scene_asset_ids'>,
): DeletedDocumentMeta {
  return {
    id: row.id,
    folderId: row.folder_id,
    rootFolderId: row.root_folder_id,
    kind: row.kind as DocumentKind,
    title: row.title,
    assetId: row.asset_id ?? undefined,
    pageCount: row.page_count ?? undefined,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
    deletedAt: toIsoUtc(row.deleted_at),
  };
}

export function toDeletedDocument(
  row: Omit<DeletedDocumentRow, 'owner_id' | 'scene_asset_ids'>,
): DeletedDocumentRecord {
  return {
    ...toDeletedDocumentMeta(row),
    content: fromContentJson(row.content),
  };
}

/** Postgres returns "+00:00" with microseconds. Use the same format as local records. */
function toIsoUtc(timestamp: string): string {
  return new Date(timestamp).toISOString();
}
