/** Mapping between database rows (snake_case) and the persistence contract. */
import type { AssetReferences } from '../lib/assetReferences';
import type {
  CreateDocumentInput,
  DocumentContent,
  DocumentKind,
  DocumentMeta,
  FolderRecord,
} from '../types';
import type { Json, Tables, TablesInsert } from './database.types';

type FolderRow = Tables<'folders'>;
type DocumentRow = Tables<'documents'>;

export const FOLDER_COLUMNS = 'id, parent_id, name, created_at, updated_at';
export const DOCUMENT_META_COLUMNS =
  'id, folder_id, kind, title, asset_id, page_count, created_at, updated_at';
export const ASSET_REFERENCE_COLUMNS = 'id, folder_id, asset_id, scene_asset_ids';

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
    sceneAssetIds: row.scene_asset_ids as string[],
  };
}

/** Postgres returns "+00:00" with microseconds. Use the same format as local records. */
function toIsoUtc(timestamp: string): string {
  return new Date(timestamp).toISOString();
}
