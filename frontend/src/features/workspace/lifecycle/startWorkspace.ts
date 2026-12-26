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

function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
  if (!isEverythingSaved() || hasOpenOffers()) event.preventDefault();
  void saveOpenSessions();
}
