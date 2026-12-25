import type { Repositories } from '../types';
import { createDatabaseProvider } from './database';
import { createHistoryDatabaseProvider } from './historyDatabase';
import { LocalAssetStore } from './LocalAssetStore';
import { createLocalStudy } from './localStudy';
import { createLocalTrash } from './localTrash';
import { createLocalVersions } from './localVersions';
import { LocalWorkspaceRepository } from './LocalWorkspaceRepository';

export interface LocalRepositories extends Repositories {
  workspace: LocalWorkspaceRepository;
  mode: 'local';
}

/** Tests use a database and a clock of their own. */
export function createLocalRepositories(name = 'innki', now = Date.now): LocalRepositories {
  const database = createDatabaseProvider(name);
  const historyDatabase = createHistoryDatabaseProvider(`${name}-history`);
  const assets = new LocalAssetStore(database, historyDatabase);
  const workspace = new LocalWorkspaceRepository(database, assets);
  const stores = { database, historyDatabase, assets, now };
  const history = { ...createLocalVersions(stores), ...createLocalTrash(stores, workspace) };
  const study = createLocalStudy(`${name}-study`);
  return { mode: 'local', assets, workspace, history, study };
}
