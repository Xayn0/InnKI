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
  const statsScrollToken =
    homeView === 'study' ? usePlaceStore.getState().statsScrollToken + 1 : undefined;
  go({
    notebookId: null,
    homeView,
    ...(statsScrollToken !== undefined ? { statsScrollToken } : {}),
  });
  remember();
}

export function setHomeStatsExpanded(expanded: boolean): void {
  const homeView: HomeView = expanded ? 'study' : 'notebooks';
  usePlaceStore.setState({ homeView });
  const { notebookId } = usePlaceStore.getState();
  writeTabStorage(PLACE_KEY, JSON.stringify({ notebookId, homeView }));
}

export function openInEditor(documentId: string): void {
  const { folders, documents } = useLibraryStore.getState();
  const document = documents.find(({ id }) => id === documentId);
  if (document) openNotebook(notebookOf(folders, document.folderId));
  useEditorStore.getState().open(documentId);
  usePanelStore.setState({ drawer: null });
}

export function restorePlace({ isSameUser }: { isSameUser: boolean }): void {
  const { notebookId, homeView } = parsePlace(isSameUser ? readTabStorage(PLACE_KEY) : null);
  go({ notebookId: notebookId !== null && exists(notebookId) ? notebookId : null, homeView }, true);
}

export function leaveMissingNotebook(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId !== null && !exists(notebookId)) goHome('notebooks');
}

export function closeTabsOfOthers(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId !== null) useEditorStore.getState().retain(idsIn(notebookId));
}

export function saveOpenTabs(): void {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId === null || useLibraryStore.getState().status !== 'ready') return;
  writeStorage(tabsKey(notebookId), JSON.stringify(useEditorStore.getState().layout));
}

export function followHistory(): void {
  window.addEventListener('popstate', ({ state }) => {
    if (useLibraryStore.getState().status !== 'ready') return;
    const { notebookId, homeView } = parsePlace(JSON.stringify(state));
    go({ notebookId: notebookId !== null && exists(notebookId) ? notebookId : null, homeView });
    writeTabStorage(
      PLACE_KEY,
      JSON.stringify({ notebookId: usePlaceStore.getState().notebookId, homeView }),
    );
  });
}

function go(place: Partial<Place>, shouldLoadTabs = false): void {
  const before = usePlaceStore.getState().notebookId;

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
