/**
 * WorkspaceRepository for signed-in users (Repository pattern), on Supabase Postgres. Row-level
 * security limits every query to the caller's rows, so no query here filters by owner. The client can
 * belong to somebody else by the time a slow task gets here, though. New rows therefore say whose they
 * are, and the database refuses them if that is not the caller.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PersistenceError } from '../errors';
import { discardAssets, unusedAssetIds, type AssetReferences } from '../lib/assetReferences';
import { ContentSync, type ContentBackend } from '../lib/ContentSync';
import { subtreeIds } from '../lib/folderTree';
import type {
  AssetStore,
  CreateDocumentInput,
  DocumentContent,
  DocumentMeta,
  FolderRecord,
  WorkspaceRepository,
} from '../types';
import type { Database, Tables } from './database.types';
import { unwrap } from './errors';
import { fetchAllPages } from './fetchAllPages';
import {
  ASSET_REFERENCE_COLUMNS,
  DOCUMENT_META_COLUMNS,
  FOLDER_COLUMNS,
  fromContentJson,
  toAssetReferences,
  toContentJson,
  toDocumentInsert,
  toDocumentMeta,
  toFolder,
} from './rows';

type Client = SupabaseClient<Database>;
type AssetReferenceRow = Pick<
  Tables<'documents'>,
  'id' | 'folder_id' | 'asset_id' | 'scene_asset_ids'
>;

export type RetainedAssetReferences = () => Promise<AssetReferences[] | null>;

export class SupabaseWorkspaceRepository implements WorkspaceRepository {
  private readonly client: Client;
  private readonly userId: string;
  private readonly assets: AssetStore;
  private readonly contentSync: ContentSync;
  private retainedAssets: RetainedAssetReferences;

  constructor(
    client: Client,
    userId: string,
    assets: AssetStore,
    retainedAssets: RetainedAssetReferences = async () => [],
  ) {
    this.client = client;
    this.userId = userId;
    this.assets = assets;
    this.retainedAssets = retainedAssets;
    this.contentSync = new ContentSync(createContentBackend(client));
  }

  setRetainedAssets(retainedAssets: RetainedAssetReferences): void {
    this.retainedAssets = retainedAssets;
  }

  async listFolders(): Promise<FolderRecord[]> {
    const rows = await fetchAllPages((from, to) =>
      this.client.from('folders').select(FOLDER_COLUMNS).order('id').range(from, to),
    );
    return rows.map(toFolder);
  }

  async createFolder(input: {
    id?: string;
    name: string;
    parentId: string | null;
  }): Promise<FolderRecord> {
    const response = await this.client
      .from('folders')
      .insert({
        id: input.id,
        owner_id: this.userId,
        name: input.name,
        parent_id: input.parentId,
      })
      .select(FOLDER_COLUMNS)
      .single();
    return toFolder(unwrap(response));
  }

  async updateFolder(
    id: string,
    patch: { name?: string; parentId?: string | null },
  ): Promise<void> {
    const response = await this.client
      .from('folders')
      .update({ name: patch.name, parent_id: patch.parentId })
      .eq('id', id)
      .select('id');
    if (unwrap(response).length === 0) {
      throw new PersistenceError('not-found', 'This folder no longer exists.');
    }
  }

  async deleteFolder(id: string): Promise<void> {
    const [folders, documents] = await Promise.all([
      this.listFolders(),
      this.listAssetReferences(),
    ]);
    const folderIds = subtreeIds(folders, id);
    await this.deleteWithAssets(
      documents,
      ({ folder_id }) => folder_id !== null && folderIds.has(folder_id),
      // Subfolders and documents go with it (on delete cascade).
      async () => {
        unwrap(await this.client.from('folders').delete().eq('id', id).select('id'));
      },
    );
  }

  async listDocuments(): Promise<DocumentMeta[]> {
    const rows = await fetchAllPages((from, to) =>
      this.client.from('documents').select(DOCUMENT_META_COLUMNS).order('id').range(from, to),
    );
    return rows.map(toDocumentMeta);
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentMeta> {
    const response = await this.client
      .from('documents')
      .insert({ ...toDocumentInsert(input), owner_id: this.userId })
      .select(DOCUMENT_META_COLUMNS)
      .single();
    const row = unwrap(response);
    this.contentSync.created(row.id, { content: input.content, version: row.updated_at });
    return toDocumentMeta(row);
  }

  async updateDocumentMeta(
    id: string,
    patch: { title?: string; folderId?: string | null },
  ): Promise<void> {
    const response = await this.client
      .from('documents')
      .update({ title: patch.title, folder_id: patch.folderId })
      .eq('id', id)
      .select('id');
    if (unwrap(response).length === 0) throw documentNotFound();
  }

  loadContent(id: string): Promise<DocumentContent> {
    return this.contentSync.load(id);
  }

  saveContent(id: string, content: DocumentContent): Promise<void> {
    return this.contentSync.save(id, content);
  }

  deleteDocument(id: string): Promise<void> {
    return this.contentSync.remove(id, async () => {
      await this.deleteWithAssets(
        await this.listAssetReferences(),
        (document) => document.id === id,
        async () => {
          unwrap(await this.client.from('documents').delete().eq('id', id).select('id'));
        },
      );
    });
  }

  private listAssetReferences(): Promise<AssetReferenceRow[]> {
    return fetchAllPages((from, to) =>
      this.client.from('documents').select(ASSET_REFERENCE_COLUMNS).order('id').range(from, to),
    );
  }

  /** Rows go first: a file without a document is harmless, a document without its file is not. */
  private async deleteWithAssets(
    documents: AssetReferenceRow[],
    isDeleted: (document: AssetReferenceRow) => boolean,
    deleteRows: () => Promise<void>,
  ): Promise<void> {
    const deleted = documents.filter(isDeleted).map(toAssetReferences);
    const remaining = documents.filter((row) => !isDeleted(row)).map(toAssetReferences);
    await deleteRows();
    if (deleted.length === 0) return;
    const retained = await this.retainedAssets();
    // If history cannot be checked (e.g. network hiccup), keep the files rather than risk loss.
    if (retained === null) return;
    await discardAssets(this.assets, unusedAssetIds(deleted, [...remaining, ...retained]));
  }
}

/** Uses `updated_at`, which a trigger changes on every update, as the content version. */
function createContentBackend(client: Client): ContentBackend {
  return {
    async read(id) {
      const response = await client.from('documents').select('content, updated_at').eq('id', id);
      const [row] = unwrap(response);
      if (!row) throw documentNotFound();
      return { content: fromContentJson(row.content), version: row.updated_at };
    },

    async write(id, content, expected) {
      const response = await client
        .from('documents')
        .update({ content: toContentJson(content) })
        .eq('id', id)
        .eq('updated_at', String(expected))
        .select('updated_at');
      return unwrap(response)[0]?.updated_at ?? null;
    },
  };
}

function documentNotFound(): PersistenceError {
  return new PersistenceError('not-found', 'This document no longer exists.');
}
