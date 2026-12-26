import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { importLocalDocuments, type ImportResult } from './importLocalDocuments';
import { createLocalRepositories } from './local/createLocalRepositories';
import type { Database } from './supabase/database.types';
import { SupabaseAssetStore } from './supabase/SupabaseAssetStore';
import { createSupabaseStudy } from './supabase/supabaseStudy';
import { createSupabaseTrash } from './supabase/supabaseTrash';
import { createSupabaseVersions } from './supabase/supabaseVersions';
import { SupabaseWorkspaceRepository } from './supabase/SupabaseWorkspaceRepository';
import type { DocumentContent, DocumentMeta, Repositories } from './types';

const local = createLocalRepositories();
let active: Repositories = local;

let openAgain: () => Repositories = () => createLocalRepositories();
const listeners = new Set<() => void>();

export function getRepositories(): Repositories {
  return active;
}

export function subscribeToRepositories(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRepositories(): Repositories {
  return useSyncExternalStore(subscribeToRepositories, getRepositories);
}

export function connectAccount(client: SupabaseClient<Database>, userId: string): void {
  const open = (): Repositories => {
    const assets = new SupabaseAssetStore(client, userId);
    const workspace = new SupabaseWorkspaceRepository(client, userId, assets);
    const history = {
      ...createSupabaseVersions(client, userId, assets),
      ...createSupabaseTrash(client, assets),
    };
    const study = createSupabaseStudy(client, userId);
    return { mode: 'cloud', accountId: userId, assets, workspace, history, study };
  };
  openAgain = open;
  activate(open());
}

export function disconnectAccount(): void {
  openAgain = () => createLocalRepositories();
  if (active !== local) activate(local);
}

export function openForReading(): Repositories {
  return openAgain();
}

export function announceNewDocuments(): void {
  activate({ ...active });
}

export function listDocumentsOnDevice(): Promise<DocumentMeta[]> {
  return local.workspace.listDocumentsFor(active.accountId);
}

export function loadDocumentOnDevice(documentId: string): Promise<DocumentContent> {
  return local.workspace.loadContent(documentId);
}

export async function importDocumentsFromDevice(
  documentIds: readonly string[],
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const account = active;
  if (account.mode !== 'cloud') throw new Error('Importing requires a signed-in user.');
  try {
    const allowed = new Set((await listDocumentsOnDevice()).map(({ id }) => id));
    const ids = documentIds.filter((id) => allowed.has(id));
    return await importLocalDocuments(local, account, ids, onProgress);
  } finally {
    if (active === account) announceNewDocuments();
  }
}

function activate(repositories: Repositories): void {
  active = repositories;
  for (const listener of listeners) listener();
}
