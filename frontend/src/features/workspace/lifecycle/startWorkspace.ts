/**
 * Starts everything that runs for as long as the app is open: loading the workspace, following
 * sign-in and sign-out, ending unused sessions, creating the assistant's documents, making room for
 * its results and saving before the page goes away.
 */
import { onChangePlaced, setDocumentCreator } from '@/features/ai';
import { subscribeToRepositories } from '@/services/persistence';
import { createProposedDraft } from '../actions/createProposedDraft';
import {
  endUnusedSessions,
  flushSessions,
  saveBeforeLeaving,
  selectOverallSaveStatus,
  useSessionStore,
} from '../sessions/sessionStore';
import { selectFocusedDocumentId, useEditorStore } from '../state/editorStore';
import { uncoverCanvas } from '../state/panelStore';
import { connectWorkspace, refreshLibrary, saveOpenTabs } from './connectWorkspace';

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

  setDocumentCreator(createProposedDraft);
  onChangePlaced((documentId) => {
    if (documentId === selectFocusedDocumentId(useEditorStore.getState())) uncoverCanvas();
  });

  // Tablets rarely close a page: they hide it and may discard it later without further notice.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveBeforeLeaving();
    else void refreshLibrary();
  });
  window.addEventListener('focus', () => void refreshLibrary());
  window.addEventListener('pagehide', saveBeforeLeaving);
  window.addEventListener('online', () => void flushSessions());
  window.addEventListener('beforeunload', warnAboutUnsavedChanges);
}

/** A page that closes cuts off its running saves. While the browser asks, they usually finish. */
function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
  if (selectOverallSaveStatus(useSessionStore.getState()) !== 'saved') event.preventDefault();
  void flushSessions();
}
