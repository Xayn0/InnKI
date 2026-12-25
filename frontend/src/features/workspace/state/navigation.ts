/**
 * Getting around between the dashboard and the notebooks, each of which remembers its own tabs. The app
 * opens on the dashboard, but a tab that is only reloaded comes back to where it was. The back button of
 * the browser works as well.
 */
import { getRepositories } from '@/services/persistence';
import { readStorage, readTabStorage, writeStorage, writeTabStorage } from '@/shared/lib/storage';
import { createEditorLayout, parseEditorLayout, retainDocuments } from '../model/editorLayout';
import { documentsIn, LOOSE_NOTES, notebookOf } from '../model/notebooks';
import { useEditorStore } from './editorStore';
import { useExplorerStore } from './explorerStore';
import { useLibraryStore } from './libraryStore';
import { usePanelStore } from './panelStore';
import { parsePlace, PLACE_KEY, usePlaceStore, type HomeView, type Place } from './placeStore';

export function openNotebook(notebookId: string): void {
  if (usePlaceStore.getState().notebookId === notebookId) return;
  go({ notebookId });
  remember();
}

export function goHome(homeView: HomeView = usePlaceStore.getState().homeView): void {
  go({ notebookId: null, homeView });
  remember();
}

/** Opens a document in its notebook, and on narrow screens closes the drawer that covers it. */
export function openInEditor(documentId: string): void {
  const { folders, documents } = useLibraryStore.getState();
  const document = documents.find(({ id }) => id === documentId);
  if (document) openNotebook(notebookOf(folders, document.folderId));
  useEditorStore.getState().open(documentId);
  usePanelStore.setState({ drawer: null });
}

/**
 * Once the lists are there: back to where this tab was before a reload. If that is gone, or somebody else
 * is here now, to the dashboard.
 */
export function restorePlace({ isSameUser }: { isSameUser: boolean }): void {
  const { notebookId, homeView } = parsePlace(isSameUser ? readTabStorage(PLACE_KEY) : null);
  go({ notebookId: notebookId !== null && exists(notebookId) ? notebookId : null, homeView }, true);
}

/** Call it after the lists have changed, because the open notebook can be gone. */
export function leaveMissingNotebook(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId !== null && !exists(notebookId)) goHome('notebooks');
}

/** Closes the tabs of documents that are now in another notebook. */
export function closeTabsOfOthers(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId !== null) useEditorStore.getState().retain(idsIn(notebookId));
}

/** Remembers the open tabs, separately for guest and account. Call it on every tab change. */
export function saveOpenTabs(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId === null || useLibraryStore.getState().status !== 'ready') return;
  writeStorage(tabsKey(notebookId), JSON.stringify(useEditorStore.getState().layout));
}

/** Follows the back and forward buttons. Call it once, when the app starts. */
export function followHistory(): void {
  window.addEventListener('popstate', ({ state }) => {
    if (useLibraryStore.getState().status !== 'ready') return;
    const { notebookId, homeView } = parsePlace(JSON.stringify(state));
    go({ notebookId: notebookId !== null && exists(notebookId) ? notebookId : null, homeView });
    writeTabStorage(PLACE_KEY, JSON.stringify(usePlaceStore.getState()));
  });
}

function go(place: Partial<Place>, shouldLoadTabs = false): void {
  const before = usePlaceStore.getState().notebookId;
  // Before the tabs, whose changes are saved for the place of the moment.
  usePlaceStore.setState(place);
  const { notebookId } = usePlaceStore.getState();
  if (!shouldLoadTabs && notebookId === before && notebookId !== null) return;
  useExplorerStore.getState().clear();
  useExplorerStore.setState({ undoMove: null });
  usePanelStore.setState({ drawer: null });
  useEditorStore
    .getState()
    .setLayout(notebookId === null ? createEditorLayout() : savedLayout(notebookId));
}

function remember(): void {
  const { notebookId, homeView } = usePlaceStore.getState();
  const place = { notebookId, homeView };
  writeTabStorage(PLACE_KEY, JSON.stringify(place));
  history.pushState(place, '');
}

function savedLayout(notebookId: string) {
  // Before version 1.3, all documents shared one list of tabs.
  const saved =
    readStorage(tabsKey(notebookId)) ?? readStorage(`innki.tabs.${getRepositories().mode}`);
  return retainDocuments(parseEditorLayout(saved), idsIn(notebookId));
}

function idsIn(notebookId: string): Set<string> {
  const { folders, documents } = useLibraryStore.getState();
  return new Set(documentsIn(notebookId, folders, documents).map(({ id }) => id));
}

function exists(notebookId: string): boolean {
  if (notebookId === LOOSE_NOTES) return true;
  const folder = useLibraryStore.getState().folders.find(({ id }) => id === notebookId);
  return folder?.parentId === null;
}

function tabsKey(notebookId: string): string {
  return `innki.tabs.${getRepositories().mode}.${notebookId}`;
}
