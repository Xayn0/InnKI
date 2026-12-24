/**
 * Holds the repositories for the current auth state: local for guests, cloud when signed in.
 * The auth feature calls connectAccount / disconnectAccount; everyone else only reads. That way
 * this layer does not depend on any feature.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import {
  importLocalDocuments,
  type ImportResult,
  type LocalRepositories,
} from './importLocalDocuments';
import { createDatabaseProvider } from './local/database';
import { createHistoryDatabaseProvider } from './local/historyDatabase';
import { LocalAssetStore } from './local/LocalAssetStore';
import { LocalHistoryRepository } from './local/LocalHistoryRepository';
import { LocalWorkspaceRepository } from './local/LocalWorkspaceRepository';
import type { Database } from './supabase/database.types';
import { SupabaseAssetStore } from './supabase/SupabaseAssetStore';
import { SupabaseHistoryRepository } from './supabase/SupabaseHistoryRepository';
import { SupabaseWorkspaceRepository } from './supabase/SupabaseWorkspaceRepository';
import type { DocumentContent, DocumentMeta, Repositories } from './types';

const local = createLocalRepositories();
let active: Repositories = local;
/** Opens the active repositories a second time. */
let openAgain: () => Repositories = createLocalRepositories;
const listeners = new Set<() => void>();

/** The repositories for the current auth state. Look them up when needed instead of caching. */
export function getRepositories(): Repositories {
  return active;
}

/**
 * Notified when the active repositories change: on sign-in, on sign-out, and after an import
 * added documents to the account. Reload the folder and document lists each time.
 */
export function subscribeToRepositories(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook returning the active repositories (re-renders on change). */
export function useRepositories(): Repositories {
  return useSyncExternalStore(subscribeToRepositories, getRepositories);
}

/** Switches to the account of the user `client` is signed in as. */
export function connectAccount(client: SupabaseClient<Database>, userId: string): void {
  const open = (): Repositories => {
    const assets = new SupabaseAssetStore(client, userId);
    const workspace = new SupabaseWorkspaceRepository(client, userId, assets);
    const history = new SupabaseHistoryRepository(client, userId, workspace, assets);
    workspace.setRetainedAssets(() => history.listAssetReferences());
    return { mode: 'cloud', accountId: userId, assets, workspace, history };
  };
  openAgain = open;
  activate(open());
}

/** Switches back to the documents stored in this browser. */
export function disconnectAccount(): void {
  openAgain = createLocalRepositories;
  if (active !== local) activate(local);
}

/**
 * The same data through repositories of its own, for reading all of it. Loading a document through the
 * active ones would make them forget which version an open editor has seen.
 */
export function openForReading(): Repositories {
  return openAgain();
}

/** Makes the app reload its lists, after documents were added without it. */
export function announceNewDocuments(): void {
  activate({ ...active });
}

/** Guest documents that are still stored in this browser and may be offered to whoever is signed in. */
export function listDocumentsOnDevice(): Promise<DocumentMeta[]> {
  return local.workspace.listDocumentsFor(active.accountId);
}

export function loadDocumentOnDevice(documentId: string): Promise<DocumentContent> {
  return local.workspace.loadContent(documentId);
}

/** Moves the given guest documents into the connected account, along with the folders. */
export async function importDocumentsFromDevice(
  documentIds: readonly string[],
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const account = active;
  if (account.mode !== 'cloud') throw new Error('Importing requires a signed-in user.');
  try {
    // The ids can come from an offer that was made to an earlier user of this browser.
    const allowed = new Set((await listDocumentsOnDevice()).map(({ id }) => id));
    const ids = documentIds.filter((id) => allowed.has(id));
    return await importLocalDocuments(local, account, ids, onProgress);
  } finally {
    // Also after a partial import.
    if (active === account) announceNewDocuments();
  }
}

/** Subscribers notice the change because the object is a new one. */
function activate(repositories: Repositories): void {
  active = repositories;
  for (const listener of listeners) listener();
}

function createLocalRepositories(): LocalRepositories {
  const database = createDatabaseProvider();
  const historyDatabase = createHistoryDatabaseProvider();
  const assets = new LocalAssetStore(database);
  const workspace = new LocalWorkspaceRepository(database, assets);
  const history = new LocalHistoryRepository(historyDatabase, database, workspace, assets);
  workspace.setRetainedAssets(() => history.listAssetReferences());
  return { mode: 'local', assets, workspace, history };
}
