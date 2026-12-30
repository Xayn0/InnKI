import { onChangePlaced, setDocumentCreator, setNoteLibrary } from '@/features/ai';
import { finishFollowUp, useAuthReturnStore } from '@/features/auth';
import { provideNotebooks, saveStudyTime, startStudyClock } from '@/features/study';
import { holdPageOpen, subscribeToRepositories } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { createProposedDraft } from '../actions/createProposedDraft';
import { dismissDeleteMessage } from '../actions/deleteItems';
import { dismissMoveMessage } from '../actions/moveItems';
import { createNotebook } from '../actions/notebookActions';
import { noteLibrary } from '../actions/noteLibrary';
import { listNotebooks, LOOSE_NOTES } from '../model/notebooks';
import { evenSplit } from '../model/panelRoom';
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
import {
  DRAWER_WIDTH,
  isCompactScreen,
  isPhoneScreen,
  selectIsPanelOpen,
  uncoverCanvas,
  usePanelStore,
} from '../state/panelStore';
import { currentRoot, isInNotebook, usePlaceStore } from '../state/placeStore';
import { useUiStore } from '../state/uiStore';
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
  useEditorStore.subscribe((state, previous) => {
    saveOpenTabs();
    endUnusedSessions();
    if (previous.layout.groups.length <= 1 && state.layout.groups.length > 1) {
      resetSplitRatio();
    }
  });
  watchReturnToSettings();
  watchDialogToasts();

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

function resetSplitRatio(): void {
  const panel = usePanelStore.getState();
  const isCompact = isCompactScreen();
  const isPhone = isPhoneScreen();
  const takesLeft = selectIsPanelOpen('sidebar', isCompact)(panel) && !isCompact;
  const takesRight = selectIsPanelOpen('assistant', isCompact)(panel) && !isPhone;
  const left = takesLeft ? panel.widths.sidebar : 0;
  const right = takesRight ? (isCompact ? DRAWER_WIDTH : panel.widths.assistant) : 0;
  panel.setSplitRatio(evenSplit({ left, right }, window.innerWidth));
}

function watchReturnToSettings(): void {
  const check = () => {
    const isReady = useLibraryStore.getState().status === 'ready';
    const isBack = useAuthReturnStore.getState().followUp?.type === 'back-to-settings';
    if (!isReady || !isBack) return;
    finishFollowUp();
    useUiStore.getState().openDialog({ type: 'settings', section: 'account' });
    toast.success('You signed in again', { description: 'Go on where you left off.' });
  };
  check();
  useLibraryStore.subscribe(check);
  useAuthReturnStore.subscribe(check);
}

function watchDialogToasts(): void {
  useUiStore.subscribe((state, previous) => {
    const type = state.dialog?.type;
    if (type === previous.dialog?.type) return;
    if (type === 'delete') {
      dismissMoveMessage();
      dismissDeleteMessage();
    } else if (type === 'recently-deleted') {
      dismissDeleteMessage();
    }
  });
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
