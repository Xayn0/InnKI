/**
 * Public API of the history feature: version history, Recently deleted, and scene restore command.
 */
import { lazy } from 'react';

export const RecentlyDeletedDialog = lazy(async () => ({
  default: (await import('./components/RecentlyDeletedDialog')).RecentlyDeletedDialog,
}));
export type { RecentlyDeletedDialogProps } from './components/RecentlyDeletedDialog';
export { RecentlyDeletedEntry } from './components/RecentlyDeletedEntry';
export const VersionHistoryDialog = lazy(async () => ({
  default: (await import('./components/VersionHistoryDialog')).VersionHistoryDialog,
}));
export type { VersionHistoryDialogProps } from './components/VersionHistoryDialog';
export { ReplaceSceneCommand } from './model/ReplaceSceneCommand';
export {
  clearTrashCount,
  countTopLevelDeleted,
  refreshTrashCount,
  setTrashCount,
  useTrashStore,
} from './state/trashStore';
