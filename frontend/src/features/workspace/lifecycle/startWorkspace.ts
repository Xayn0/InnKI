/**
 * Starts everything that runs for as long as the app is open: loading the workspace, following
 * sign-in and sign-out, ending unused sessions and saving before the page goes away.
 */
import { getRepositories, subscribeToRepositories } from '@/services/persistence';
import {
  endUnusedSessions,
  flushSessions,
  selectOverallSaveStatus,
  useSessionStore,
} from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { connectWorkspace, saveOpenTabs } from './connectWorkspace';

let started = false;

/**
 * Call once the auth state is known, so that a signed-in user does not see guest documents flash
 * by. Later calls do nothing.
 */
export function startWorkspace(): void {
  if (started) return;
  started = true;

  void connectWorkspace();
  subscribeToRepositories(() => void connectWorkspace());
  useEditorStore.subscribe(() => {
    saveOpenTabs();
    endUnusedSessions();
  });

  // Tablets rarely close a page: they hide it and may discard it later without further notice.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushSessions();
  });
  window.addEventListener('pagehide', () => void flushSessions());
  window.addEventListener('online', () => void flushSessions());
  window.addEventListener('beforeunload', warnAboutUnsavedChanges);
}

/** Saving in this browser finishes even while the page closes. A request to the server may not. */
function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
  const status = selectOverallSaveStatus(useSessionStore.getState());
  void flushSessions();
  if (status === 'failed' || (status !== 'saved' && getRepositories().mode === 'cloud')) {
    event.preventDefault();
  }
}
