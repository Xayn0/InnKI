/**
 * WorkspaceRepository for guests (Repository pattern): everything stays in this browser's
 * IndexedDB. Every method that touches more than one record does so in a single transaction, so
 * a closed tab never leaves half of a change behind.
 */
import type { IDBPTransaction, StoreNames } from 'idb';
import { PersistenceError } from '../errors';
import {
  collectSceneAssetIds,
  discardAssets,
  unusedAssetIds,
  type AssetReferences,
} from '../lib/assetReferences';
import { ContentSync, type ContentBackend, type ContentVersion } from '../lib/ContentSync';
import { subtreeIds } from '../lib/folderTree';
import type {
  AssetStore,
  CreateDocumentInput,
  DocumentContent,
  DocumentMeta,
  FolderRecord,
  WorkspaceRepository,
} from '../types';
import type { DatabaseProvider, LocalDocument, LocalSchema } from './database';

type WriteTransaction = IDBPTransaction<LocalSchema, StoreNames<LocalSchema>[], 'readwrite'>;

const INITIAL_VERSION = 1;

/** The title of unsaved work from an account, from before the document said which account it was. */
const UNSAVED_COPY_TITLE = / \(unsaved copy\)$/;

export type RetainedAssetReferences = () => Promise<AssetReferences[] | null>;

export class LocalWorkspaceRepository implements WorkspaceRepository {
  private readonly database: DatabaseProvider;
  private readonly assets: AssetStore;
  private readonly contentSync: ContentSync;
  private retainedAssets: RetainedAssetReferences;

  constructor(
    database: DatabaseProvider,
    assets: AssetStore,
    retainedAssets: RetainedAssetReferences = async () => [],
  ) {
    this.database = database;
    this.assets = assets;
    this.retainedAssets = retainedAssets;
    this.contentSync = new ContentSync(createContentBackend(database));
  }

  /** Connects version history and Recently deleted so their files are not removed early. */
  setRetainedAssets(retainedAssets: RetainedAssetReferences): void {
    this.retainedAssets = retainedAssets;
  }

  async listFolders(): Promise<FolderRecord[]> {
    const db = await this.database();
    return db.getAll('folders');
  }

  async createFolder(input: {
    id?: string;
    name: string;
    parentId: string | null;
  }): Promise<FolderRecord> {
    const createdAt = now();
    const folder: FolderRecord = {
      id: input.id ?? crypto.randomUUID(),
      parentId: input.parentId,
      name: input.name,
      createdAt,
      updatedAt: createdAt,
    };
    await this.transact(async (tx) => {
      await requireFolder(tx, folder.parentId);
      await tx.objectStore('folders').add(folder);
    });
    return folder;
  }

  async updateFolder(
    id: string,
    patch: { name?: string; parentId?: string | null },
  ): Promise<void> {
    await this.transact(async (tx) => {
      const folder = await requireFolder(tx, id);
      if (patch.parentId) {
        await requireFolder(tx, patch.parentId);
        const folders = await tx.objectStore('folders').getAll();
        if (subtreeIds(folders, id).has(patch.parentId)) {
          throw new PersistenceError('invalid-move', 'A folder cannot be moved into itself.');
        }
      }
      await tx.objectStore('folders').put({ ...folder, ...patch, updatedAt: now() });
    });
  }

  async deleteFolder(id: string): Promise<void> {
    const removal = await this.transact(async (tx) => {
      const folderIds = subtreeIds(await tx.objectStore('folders').getAll(), id);
      for (const folderId of folderIds) await tx.objectStore('folders').delete(folderId);
      return deleteDocuments(tx, ({ folderId }) => folderId !== null && folderIds.has(folderId));
    });
    await this.discardUnused(removal);
  }

  async listDocuments(): Promise<DocumentMeta[]> {
    const db = await this.database();
    return (await db.getAll('documents')).map(toMeta);
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentMeta> {
    const { content, copyOf, ...fields } = input;
    const createdAt = now();
    const document: LocalDocument = {
      ...fields,
      id: input.id ?? crypto.randomUUID(),
      createdAt,
      updatedAt: createdAt,
      sceneAssetIds: collectSceneAssetIds(content.scene),
    };
    await this.transact(async (tx) => {
      await requireFolder(tx, document.folderId);
      const original = copyOf && (await tx.objectStore('documents').get(copyOf));
      if (original) document.accountId ??= original.accountId;
      await tx.objectStore('documents').add(document);
      await tx.objectStore('contents').add({ id: document.id, version: INITIAL_VERSION, content });
    });
    this.contentSync.created(document.id, { content, version: INITIAL_VERSION });
    return toMeta(document);
  }

  async updateDocumentMeta(
    id: string,
    patch: { title?: string; folderId?: string | null },
  ): Promise<void> {
    await this.transact(async (tx) => {
      const document = await tx.objectStore('documents').get(id);
      if (!document) throw documentNotFound();
      await requireFolder(tx, patch.folderId ?? null);
      await tx.objectStore('documents').put({ ...document, ...patch, updatedAt: now() });
    });
  }

  loadContent(id: string): Promise<DocumentContent> {
    return this.contentSync.load(id);
  }

  saveContent(id: string, content: DocumentContent): Promise<void> {
    return this.contentSync.save(id, content);
  }

  async deleteDocument(id: string): Promise<void> {
    await this.contentSync.remove(id, async () => {
      const removal = await this.transact((tx) =>
        deleteDocuments(tx, (document) => document.id === id),
      );
      await this.discardUnused(removal);
    });
  }

  /* Used only by the import into an account (importLocalDocuments.ts). */

  /**
   * The documents that may be offered to an account: those that were created here without one, and
   * its own unsaved work. The unsaved work of others must never end up there.
   */
  async listDocumentsFor(accountId: string | undefined): Promise<DocumentMeta[]> {
    const db = await this.database();
    const documents = await db.getAll('documents');
    const isAllowed = (document: LocalDocument) =>
      document.accountId === undefined
        ? !UNSAVED_COPY_TITLE.test(document.title)
        : document.accountId === accountId;
    return documents.filter(isAllowed).map(toMeta);
  }

  /** Deletes a document unless it changed after `updatedAt`. Returns whether it was deleted. */
  async deleteDocumentIfUnchanged(id: string, updatedAt: string): Promise<boolean> {
    let deleted = false;
    await this.contentSync.remove(id, async () => {
      const removal = await this.transact(async (tx) => {
        const document = await tx.objectStore('documents').get(id);
        deleted = document?.updatedAt === updatedAt;
        return deleted
          ? deleteDocuments(tx, (candidate) => candidate.id === id)
          : { deleted: [], remaining: [] };
      });
      await this.discardUnused(removal);
    });
    return deleted;
  }

  /** Gives a document a new id and title, so it can live next to another version of itself. */
  async separateDocument(id: string, title: string): Promise<DocumentMeta> {
    return this.transact(async (tx) => {
      const document = await tx.objectStore('documents').get(id);
      const stored = await tx.objectStore('contents').get(id);
      if (!document || !stored) throw documentNotFound();

      const separated = { ...document, id: crypto.randomUUID(), title, updatedAt: now() };
      await tx.objectStore('documents').put(separated);
      await tx.objectStore('contents').put({ ...stored, id: separated.id });
      await tx.objectStore('documents').delete(id);
      await tx.objectStore('contents').delete(id);
      return toMeta(separated);
    });
  }

  /** Deletes those of the given folders that have no document anywhere below them. */
  async deleteEmptyFolders(ids: string[]): Promise<void> {
    await this.transact(async (tx) => {
      const folders = await tx.objectStore('folders').getAll();
      const documents = await tx.objectStore('documents').getAll();
      const usedFolderIds = new Set(documents.map((document) => document.folderId));
      for (const id of ids) {
        const isEmpty = [...subtreeIds(folders, id)].every(
          (folderId) => !usedFolderIds.has(folderId),
        );
        if (isEmpty) await tx.objectStore('folders').delete(id);
      }
    });
  }

  /** Discards assets that neither live documents nor history/trash reference any more. */
  private async discardUnused(removal: DocumentRemoval): Promise<void> {
    if (removal.deleted.length === 0) return;
    const retained = await this.retainedAssets();
    // If history cannot be checked, keep the files rather than risk deleting one it still uses.
    if (retained === null) return;
    await discardAssets(
      this.assets,
      unusedAssetIds(removal.deleted, [...removal.remaining, ...retained]),
    );
  }

  /** Runs `work` in one transaction. If it throws, none of its changes are kept. */
  private async transact<T>(work: (tx: WriteTransaction) => Promise<T>): Promise<T> {
    const db = await this.database();
    const tx = db.transaction(['folders', 'documents', 'contents'], 'readwrite');
    try {
      const result = await work(tx);
      await tx.done;
      return result;
    } catch (error) {
      abortQuietly(tx);
      throw error;
    }
  }
}

function createContentBackend(database: DatabaseProvider): ContentBackend {
  return {
    async read(id) {
      const db = await database();
      const stored = await db.get('contents', id);
      if (!stored) throw documentNotFound();
      return stored;
    },

    async write(id, content, expected): Promise<ContentVersion | null> {
      const db = await database();
      const tx = db.transaction(['documents', 'contents'], 'readwrite');
      const document = await tx.objectStore('documents').get(id);
      const stored = await tx.objectStore('contents').get(id);
      if (!document || !stored) throw documentNotFound();
      if (stored.version !== expected) return null;

      const version = stored.version + 1;
      await tx.objectStore('contents').put({ id, version, content });
      await tx.objectStore('documents').put({
        ...document,
        sceneAssetIds: collectSceneAssetIds(content.scene),
        updatedAt: now(),
      });
      await tx.done;
      return version;
    },
  };
}

interface DocumentRemoval {
  deleted: AssetReferences[];
  remaining: AssetReferences[];
}

/** Deletes matching documents and returns the asset references of removed and remaining ones. */
async function deleteDocuments(
  tx: WriteTransaction,
  matches: (document: LocalDocument) => boolean,
): Promise<DocumentRemoval> {
  const documents = await tx.objectStore('documents').getAll();
  const deleted = documents.filter(matches);
  for (const { id } of deleted) {
    await tx.objectStore('documents').delete(id);
    await tx.objectStore('contents').delete(id);
  }
  return {
    deleted,
    remaining: documents.filter((document) => !matches(document)),
  };
}

/** Null is the top level, which always exists. */
async function requireFolder(tx: WriteTransaction, id: string): Promise<FolderRecord>;
async function requireFolder(tx: WriteTransaction, id: string | null): Promise<FolderRecord | null>;
async function requireFolder(tx: WriteTransaction, id: string | null) {
  if (id === null) return null;
  const folder = await tx.objectStore('folders').get(id);
  if (!folder) throw new PersistenceError('not-found', 'This folder no longer exists.');
  return folder;
}

function abortQuietly(tx: WriteTransaction): void {
  // The error that got us here is the one to report, not the abort that follows from it.
  tx.done.catch(() => {});
  try {
    tx.abort();
  } catch {
    // Already finished or aborted by the browser.
  }
}

function toMeta({
  sceneAssetIds: _assets,
  accountId: _account,
  ...meta
}: LocalDocument): DocumentMeta {
  return meta;
}

function documentNotFound(): PersistenceError {
  return new PersistenceError('not-found', 'This document no longer exists.');
}

function now(): string {
  return new Date().toISOString();
}
