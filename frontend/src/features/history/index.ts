/** Public API of the history feature: earlier versions of documents, and Recently deleted. */
import { lazy } from 'react';

export const RecentlyDeletedDialog = lazy(async () => ({
  default: (await import('./components/RecentlyDeletedDialog')).RecentlyDeletedDialog,
}));
export const VersionHistoryDialog = lazy(async () => ({
  default: (await import('./components/VersionHistoryDialog')).VersionHistoryDialog,
}));
export { RecentlyDeletedEntry } from './components/RecentlyDeletedEntry';
export { ReplaceSceneCommand } from './model/ReplaceSceneCommand';
export { clearTrash, refreshTrash } from './state/trashStore';
