/**
 * Loads the workspace from the active repositories, at startup and whenever the user signs in or
 * out: first the old documents are saved to where they came from, then everything is reloaded.
 *
 * After a sign-out, nothing of the account stays on the device. What could not be saved any more is
 * only copied if the user wants that, and nobody but that account is ever offered the copy.
 */
import { clearTrashCount, refreshTrashCount } from '@/features/history';
import { getRepositories, type Repositories } from '@/services/persistence';
import { readStorage, writeStorage } from '@/shared/lib/storage';
import { toast } from '@/shared/ui';
import { useToastStore } from '@/shared/ui/toastStore';
import {
  createEditorLayout,
  openDocument,
  openDocumentIds,
  parseEditorLayout,
  retainDocuments,
} from '../model/editorLayout';
import { forgetNotesOfOthers, saveLeftNotes, takeNotesOfAccount } from '../sessions/leftNotes';
import {
  handBackUnsavedWork,
  holdUnsavedWork,
  offerUnsavedWork,
  withdrawOffers,
  type Leftover,
} from '../sessions/leftovers';
import { closeDeletedDocument, leaveSessions } from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';
import { createExampleDraft } from '../example/exampleDraft';

const WELCOMED_KEY = 'innki.welcomed';
/** Returning to the app fires several events at once, and quick switching should cost nothing. */
const MIN_REFRESH_INTERVAL_MS = 5000;

/** What the workspace shows, or tried to: loading it can fail. Null before the first attempt. */
let connected: Repositories | null = null;
let isLoaded = false;

/** Changes run one after the other, so signing in and out quickly cannot mix two workspaces. */
let queue: Promise<void> = Promise.resolve();

export function connectWorkspace(): Promise<void> {
  queue = queue.then(() => connect(getRepositories()));
  return queue;
}

let lastRefreshAt = -Infinity;

/**
 * Picks up what changed elsewhere. Call it when the user returns to the app. It stays quiet when
 * that fails, because the user did not ask for it and the next return tries again. Pass 0 when the
 * lists are known to be out of date.
 */
export function refreshLibrary(minIntervalMs = MIN_REFRESH_INTERVAL_MS): Promise<void> {
  const isDue = performance.now() - lastRefreshAt >= minIntervalMs;
  if (!isDue || useLibraryStore.getState().status !== 'ready') return Promise.resolve();
  lastRefreshAt = performance.now();
  queue = queue.then(reloadLibrary).catch(() => {});
  return queue;
}

/** Remembers the open tabs, separately for guest and account. Call it on every tab change. */
export function saveOpenTabs(): void {
  if (useLibraryStore.getState().status !== 'ready') return;
  const { layout } = useEditorStore.getState();
  writeStorage(tabsKey(getRepositories()), JSON.stringify(layout));
}

async function connect(repositories: Repositories): Promise<void> {
  // After an import the account stays the same and only has more documents.
  if (isLoaded && repositories.workspace === connected?.workspace) return refresh();

  // Hides the editors, so that nothing can be written while the documents are exchanged.
  useLibraryStore.setState({ status: 'loading' });
  useUiStore.setState({ dialog: null, renaming: null });
  useExplorerStore.getState().clear();
  useExplorerStore.setState({ undoMove: null });
  clearTrashCount();
  const owner = repositories.accountId ?? null;
  // Messages can name documents of the account, or show an answer about them.
  if (connected?.accountId) useToastStore.getState().toasts.forEach(({ id }) => toast.dismiss(id));
  const unsaved = await leaveDocuments(connected, owner);
  connected = repositories;
  isLoaded = false;
  withdrawOffers();
  // Before anything can fail, so that it is not forgotten. Unsaved work of an account that somebody else
  // has replaced waits without a word.
  const isOffered = (leftover: Leftover) => owner === null || leftover.owner === null;
  holdUnsavedWork(unsaved.filter((leftover) => !isOffered(leftover)));
  handBackUnsavedWork(owner);

  try {
    await useLibraryStore.getState().reload();
  } catch {
    useLibraryStore.setState({ status: 'failed' });
    offerUnsavedWork(unsaved.filter(isOffered));
    return;
  }
  if (isFirstVisit(repositories)) await openExample();
  else restoreOpenTabs(repositories);
  isLoaded = true;
  useLibraryStore.setState({ status: 'ready' });
  saveOpenTabs();
  offerUnsavedWork(unsaved.filter(isOffered));
  const { groups } = useEditorStore.getState().layout;
  void saveLeftNotes((id) => groups.some(({ activeTab }) => activeTab === id));
  void forgetNotesOfOthers(repositories);
  // Expire 30-day history/trash items and refresh the sidebar badge without delaying startup.
  void repositories.history.purgeExpired().then(refreshTrashCount, () => void refreshTrashCount());
}

async function refresh(): Promise<void> {
  try {
    await reloadLibrary();
  } catch {
    toast.error('Could not refresh your documents', {
      action: { label: 'Try again', onClick: () => void connectWorkspace() },
    });
  }
}

/** Updates the lists, and closes documents that no longer exist. */
async function reloadLibrary(): Promise<void> {
  const open = openDocumentIds(useEditorStore.getState().layout);
  const shown = useLibraryStore.getState().documents.filter(({ id }) => open.has(id));
  await useLibraryStore.getState().reload();
  const known = knownDocumentIds();
  shown.filter(({ id }) => !known.has(id)).forEach(closeDeletedDocument);
  void refreshTrashCount();
}

/** Saves and closes all documents. Returns what could not be saved, also by windows closed since. */
async function leaveDocuments(
  previous: Repositories | null,
  nextOwner: string | null,
): Promise<Leftover[]> {
  const unsaved = await leaveSessions();
  if (!previous?.accountId || previous.accountId === nextOwner) return unsaved;
  const ids = new Set(unsaved.map(({ document }) => document.id));
  const noted = takeNotesOfAccount(previous).filter(({ document }) => !ids.has(document.id));
  return [...unsaved, ...noted];
}

function restoreOpenTabs(repositories: Repositories): void {
  const saved = parseEditorLayout(readStorage(tabsKey(repositories)));
  useEditorStore.getState().setLayout(retainDocuments(saved, knownDocumentIds()));
}

function isFirstVisit({ mode }: Repositories): boolean {
  const { folders, documents } = useLibraryStore.getState();
  const isEmpty = folders.length === 0 && documents.length === 0;
  return mode === 'local' && isEmpty && readStorage(WELCOMED_KEY) === null;
}

async function openExample(): Promise<void> {
  try {
    const draft = await useLibraryStore.getState().createDocument(await createExampleDraft());
    writeStorage(WELCOMED_KEY, 'true');
    useEditorStore.getState().setLayout(openDocument(createEditorLayout(), draft.id));
  } catch (error) {
    // Nice to have. The empty workspace offers a new draft just as well.
    console.error('Could not create the example draft', error);
  }
}

function knownDocumentIds(): Set<string> {
  return new Set(useLibraryStore.getState().documents.map(({ id }) => id));
}

function tabsKey({ mode }: Repositories): string {
  return `innki.tabs.${mode}`;
}
