/**
 * Starts everything that runs for as long as the app is open: loading the workspace, following
 * sign-in and sign-out, ending unused sessions, what the assistant does with documents, making room
 * for its results and saving before the page goes away.
 */
import { onChangePlaced, setDocumentCreator, setNoteLibrary } from '@/features/ai';
import { provideNotebooks, saveStudyTime, startStudyClock } from '@/features/study';
import { holdPageOpen, subscribeToRepositories } from '@/services/persistence';
import { createProposedDraft } from '../actions/createProposedDraft';
import { createNotebook } from '../actions/notebookActions';
import { noteLibrary } from '../actions/noteLibrary';
import { listNotebooks, LOOSE_NOTES } from '../model/notebooks';
import { hasOpenOffers } from '../sessions/leftovers';
import { answerOtherWindows } from '../sessions/otherWindows';
import {
  endUnusedSessions,
  isEverythingSaved,
  saveBeforeLeaving,
  saveNotesOfClosedPages,
  saveOpenSessions,
} from '../sessions/sessionStore';
import { selectFocusedDocumentId, useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { followHistory, openNotebook, saveOpenTabs } from '../state/navigation';
import { uncoverCanvas } from '../state/panelStore';
import { currentRoot, isInNotebook, usePlaceStore } from '../state/placeStore';
import { connectWorkspace, refreshLibrary } from './connectWorkspace';
import { watchLaunchedFiles } from './watchLaunchedFiles';

let started = false;

/**
 * Call once the auth state is known, so that a signed-in user does not see guest documents flash
 * by. Later calls do nothing.
 */
export function startWorkspace(): void {
  if (started) return;
  started = true;

  holdPageOpen();
  followHistory();
  connectStudy();
  void connectWorkspace();
  watchLaunchedFiles();
  subscribeToRepositories(() => void connectWorkspace());
  useEditorStore.subscribe(() => {
    saveOpenTabs();
    endUnusedSessions();
  });

  setDocumentCreator(createProposedDraft);
  setNoteLibrary(noteLibrary);
  onChangePlaced((documentId) => {
    if (documentId === selectFocusedDocumentId(useEditorStore.getState())) uncoverCanvas();
  });

  // Tablets rarely close a page: they hide it and may discard it later without further notice.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveBeforeLeaving();
      saveStudyTime();
    } else {
      void refreshLibrary();
    }
  });
  window.addEventListener('focus', () => void refreshLibrary());
  window.addEventListener('pagehide', saveBeforeLeaving);
  window.addEventListener('pagehide', saveStudyTime);
  window.addEventListener('online', () => {
    void saveOpenSessions();
    void saveNotesOfClosedPages();
  });
  window.addEventListener('beforeunload', warnAboutUnsavedChanges);
  answerOtherWindows(async () => (await saveOpenSessions()).map(({ documentId }) => documentId));
}

/** Time is spent on notebooks, so the study feature has to know which ones there are. */
function connectStudy(): void {
  const provide = () => {
    const { folders, documents } = useLibraryStore.getState();
    const notebooks = listNotebooks(folders, documents).filter(({ id }) => id !== LOOSE_NOTES);
    provideNotebooks({ notebooks, currentId: currentRoot(), isOnDashboard: !isInNotebook() });
  };
  provideNotebooks({ create: createNotebook, open: openNotebook });
  provide();
  useLibraryStore.subscribe(provide);
  usePlaceStore.subscribe(provide);
  startStudyClock();
}

/** A page that closes cuts off its running saves. While the browser asks, they usually finish. */
function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
  if (!isEverythingSaved() || hasOpenOffers()) event.preventDefault();
  void saveOpenSessions();
}
