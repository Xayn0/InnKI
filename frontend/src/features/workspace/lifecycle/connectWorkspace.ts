/**
 * Loads the workspace from the active repositories, at startup and whenever the user signs in or
 * out: first the old documents are saved to where they came from, then everything is reloaded.
 */
import {
  getRepositories,
  type Repositories,
  type WorkspaceRepository,
} from '@/services/persistence';
import { readStorage, writeStorage } from '@/shared/lib/storage';
import { toast } from '@/shared/ui';
import {
  createEditorLayout,
  openDocument,
  openDocumentIds,
  parseEditorLayout,
  retainDocuments,
} from '../model/editorLayout';
import type { DocumentSession } from '../sessions/DocumentSession';
import { closeDeletedDocument, discardAllSessions, flushSessions } from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useExplorerStore } from '../state/explorerStore';
import { documentTitle, useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';
import { createExampleDraft } from '../example/exampleDraft';

const WELCOMED_KEY = 'innki.welcomed';
/** Returning to the app fires several events at once, and quick switching should cost nothing. */
const MIN_REFRESH_INTERVAL_MS = 5000;

/** Where the loaded documents came from, or null before the first load. */
let connected: WorkspaceRepository | null = null;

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
  if (repositories.workspace === connected) return refresh();

  // Hides the editors, so that nothing can be written while the documents are exchanged.
  useLibraryStore.setState({ status: 'loading' });
  useUiStore.setState({ dialog: null, renaming: null });
  useExplorerStore.getState().clear();
  useExplorerStore.setState({ undoMove: null });
  await leaveDocuments(repositories.workspace);
  connected = null;

  try {
    await useLibraryStore.getState().reload();
  } catch {
    useLibraryStore.setState({ status: 'failed' });
    return;
  }
  if (isFirstVisit(repositories)) await openExample();
  else restoreOpenTabs(repositories);
  connected = repositories.workspace;
  useLibraryStore.setState({ status: 'ready' });
  saveOpenTabs();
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
}

/** Saves and closes all documents. What cannot be saved is copied to the new repository. */
async function leaveDocuments(next: WorkspaceRepository): Promise<void> {
  const unsaved = await flushSessions();
  await Promise.all(unsaved.map((session) => keepCopy(session, next)));
  discardAllSessions();
}

async function keepCopy(session: DocumentSession, repository: WorkspaceRepository): Promise<void> {
  const title = documentTitle(session.documentId);
  const content = session.getContent();
  try {
    await repository.createDocument({
      kind: 'draft',
      title: `${title} (unsaved copy)`,
      folderId: null,
      content,
    });
    toast.info(`Kept a copy of “${title}”`, {
      description: 'Its latest changes could not be saved, so they are in a separate draft.',
      duration: Infinity,
    });
  } catch {
    toast.error(`The latest changes to “${title}” are lost`, { duration: Infinity });
  }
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
