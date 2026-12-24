/** Builders shared by the persistence tests. */
import { createEmptyScene, type CanvasElement } from '@/features/canvas/model/types';
import type { LocalRepositories } from './importLocalDocuments';
import { createDatabaseProvider } from './local/database';
import { createHistoryDatabaseProvider } from './local/historyDatabase';
import { LocalAssetStore } from './local/LocalAssetStore';
import { LocalHistoryRepository } from './local/LocalHistoryRepository';
import { LocalWorkspaceRepository } from './local/LocalWorkspaceRepository';
import type { DocumentContent, StoredChatMessage } from './types';

const BASE = { author: 'user', createdAt: 0, x: 0, y: 0, width: 10, height: 10 } as const;

export function textElement(id: string, text = id): CanvasElement {
  return { ...BASE, id, type: 'text', text, fontSize: 16, color: 'ink.default' };
}

export function imageElement(id: string, assetId: string): CanvasElement {
  return { ...BASE, id, type: 'image', assetId };
}

export function chatMessage(id: string, createdAt: string): StoredChatMessage {
  return { id, role: 'user', text: id, createdAt };
}

export function contentWith(
  elements: CanvasElement[],
  thread: StoredChatMessage[] = [],
): DocumentContent {
  return {
    scene: {
      ...createEmptyScene(),
      elements: Object.fromEntries(elements.map((element) => [element.id, element])),
      order: elements.map((element) => element.id),
    },
    camera: null,
    thread,
  };
}

/** Repositories on an in-memory database. Using a name again opens the same data. */
export function createTestRepositories(
  name: string = crypto.randomUUID(),
  now?: () => number,
): LocalRepositories {
  const database = createDatabaseProvider(name);
  const historyDatabase = createHistoryDatabaseProvider(`${name}-history`);
  const assets = new LocalAssetStore(database);
  const workspace = new LocalWorkspaceRepository(database, assets);
  const history = new LocalHistoryRepository(historyDatabase, database, workspace, assets, now);
  workspace.setRetainedAssets(() => history.listAssetReferences());
  return { mode: 'local', assets, workspace, history };
}
