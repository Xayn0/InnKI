/** Sessions, autosave and switching accounts, tested together against in-memory repositories. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddElementsCommand, type StrokeElement } from '@/features/canvas';
import { PersistenceError, trackWork } from '@/services/persistence';
import { toast, useToastStore } from '@/shared/ui/toastStore';
import { createEditorLayout, openDocumentIds } from '../model/editorLayout';
import type { DocumentSession } from '../sessions/DocumentSession';
import { hasOpenOffers } from '../sessions/leftovers';
import {
  endUnusedSessions,
  leaveSessions,
  openSession,
  saveBeforeLeaving,
  useSessionStore,
} from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { openNotebook } from '../state/navigation';
import { usePlaceStore } from '../state/placeStore';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { connectWorkspace, refreshLibrary } from './connectWorkspace';

const active = vi.hoisted(() => ({
  repositories: null as unknown,
  /** What Supabase says about the session that is saved in this browser. */
  session: { data: { session: null }, error: null as Error | null },
}));

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/persistence')>()),
  getRepositories: () => active.repositories,
  openForReading: () => active.repositories,
}));

vi.mock('@/features/auth', () => ({
  supabase: { auth: { getSession: async () => active.session } },
}));

const STROKE: StrokeElement = {
  id: 'stroke',
  type: 'stroke',
  author: 'user',
  createdAt: 0,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  tool: 'pen',
  color: 'ink.default',
  size: 2,
  points: [0, 0, 0.5, 10, 10, 0.5],
  simulatePressure: false,
};

let guest: MemoryRepositories;
let account: MemoryRepositories;

const accountOf = (accountId: string): MemoryRepositories =>
  Object.assign(createMemoryRepositories('cloud'), { accountId });

function use(repositories: MemoryRepositories): Promise<void> {
  active.repositories = repositories;
  return connectWorkspace();
}

/** Opens a document in a tab and returns its session. */
async function open(documentId: string): Promise<DocumentSession> {
  useEditorStore.getState().open(documentId);
  openSession(documentId);
  return vi.waitFor(() => {
    const entry = useSessionStore.getState().entries[documentId];
    if (entry?.status !== 'ready') throw new Error('Still loading');
    return entry.session;
  });
}

function draw(session: DocumentSession): void {
  session.scene.getState().execute(new AddElementsCommand([STROKE]));
}

/** The latest message with a button for keeping work, and what it says. */
const offer = () => useToastStore.getState().toasts.findLast(({ action }) => action);
const titles = () => useLibraryStore.getState().documents.map(({ title }) => title);
/** Everything that is stored in this browser outside of guest documents. */
const notes = () => Object.keys(localStorage).filter((key) => key.includes('unsaved'));

/** A note about a stroke, from a page that closed. Earlier versions did not say whose it is. */
function leaveNote(documentId: string, owner?: string | null): void {
  const value = { changed: [STROKE], removed: [], camera: null };
  const text = JSON.stringify(owner === undefined ? value : { owner, value });
  localStorage.setItem(`innki.unsaved.${documentId}`, text);
}

function closeTab(documentId: string): void {
  useEditorStore.getState().close({ groupId: 'group-1', documentId });
  endUnusedSessions();
}

const isStrokeSaved = (repositories: MemoryRepositories, documentId: string) =>
  repositories.contents.get(documentId)?.scene.order.includes(STROKE.id) ?? false;

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  usePlaceStore.setState({ notebookId: null, homeView: 'notebooks' });
  active.session = { data: { session: null }, error: null };
  guest = createMemoryRepositories('local');
  account = accountOf('ada');
  guest.seed('notes');
  account.seed('homework');
  await use(guest);
});

afterEach(async () => {
  await leaveSessions();
  useEditorStore.getState().setLayout(createEditorLayout());
  useToastStore.setState({ toasts: [] });
});

describe('document sessions', () => {
  it('loads a document once, however many panes ask for it', async () => {
    const load = vi.spyOn(guest.workspace, 'loadContent');
    const [first, second] = await Promise.all([open('notes'), open('notes')]);
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('saves and ends the session when the tab closes', async () => {
    draw(await open('notes'));
    closeTab('notes');
    await vi.waitFor(() => expect(useSessionStore.getState().entries).toEqual({}));
    expect(isStrokeSaved(guest, 'notes')).toBe(true);
  });

  it('stays until the answer of the assistant is there, although the tab is closed', async () => {
    const session = await open('notes');
    let finish = () => {};
    const run = new Promise<void>((resolve) => (finish = resolve));
    void trackWork('notes', run);
    closeTab('notes');
    await new Promise((resolve) => setTimeout(resolve, 20));
    draw(session);
    finish();
    await vi.waitFor(() => expect(useSessionStore.getState().entries).toEqual({}));
    expect(isStrokeSaved(guest, 'notes')).toBe(true);
  });

  it('keeps a closed document that could not be saved, and reopens it with the changes', async () => {
    const session = await open('notes');
    draw(session);
    guest.isOffline = true;
    closeTab('notes');
    await vi.waitFor(() =>
      expect(useToastStore.getState().toasts[0]?.message).toBe('“notes” is not saved'),
    );
    expect(await open('notes')).toBe(session);

    guest.isOffline = false;
    closeTab('notes');
    await vi.waitFor(() => expect(useSessionStore.getState().entries).toEqual({}));
    expect(isStrokeSaved(guest, 'notes')).toBe(true);
  });
});

describe('documents deleted elsewhere', () => {
  const lastToast = () => useToastStore.getState().toasts.at(-1);

  it('stops saving, closes the document and can keep a copy of it', async () => {
    const session = await open('notes');
    await guest.workspace.deleteDocument('notes');
    draw(session);
    await session.flush();

    expect(useSessionStore.getState().entries).toEqual({});
    expect(useLibraryStore.getState().documents).toEqual([]);
    expect(openDocumentIds(useEditorStore.getState().layout).size).toBe(0);

    lastToast()?.action?.onClick();
    await vi.waitFor(() => expect(useLibraryStore.getState().documents).toHaveLength(1));
    const [copy] = useLibraryStore.getState().documents;
    expect(copy?.title).toBe('notes');
    expect(isStrokeSaved(guest, copy?.id ?? '')).toBe(true);
  });

  it('notices on return to the app, along with new documents', async () => {
    await open('notes');
    await guest.workspace.deleteDocument('notes');
    guest.seed('from-tablet');
    await refreshLibrary();

    expect(useLibraryStore.getState().documents.map(({ id }) => id)).toEqual(['from-tablet']);
    expect(openDocumentIds(useEditorStore.getState().layout).size).toBe(0);
    expect(lastToast()?.message).toContain('“notes” was deleted');
  });

  it('can keep all of them after a whole folder was deleted', async () => {
    const ids = ['one', 'two', 'three', 'four', 'five'];
    ids.forEach((id) => guest.seed(id));
    await refreshLibrary(0);
    for (const id of ids) draw(await open(id));
    for (const id of ids) await guest.workspace.deleteDocument(id);
    await refreshLibrary(0);

    expect(lastToast()?.message).toContain('5 documents were deleted');
    lastToast()?.action?.onClick();
    await vi.waitFor(() => expect(titles()).toEqual(expect.arrayContaining(ids)));
  });

  it('can keep the writing on a PDF, whose file is stored again', async () => {
    const pdf = { kind: 'pdf' as const, title: 'lecture', folderId: null, assetId: 'file' };
    const content = guest.contents.get('notes');
    if (!content) throw new Error('There is no content.');
    const { id } = await guest.workspace.createDocument({ ...pdf, pageCount: 2, content });
    await use(account);
    await use(guest);
    draw(await open(id));
    await guest.workspace.deleteDocument(id);
    const deleted = new PersistenceError('not-found', 'Gone.');
    vi.spyOn(guest.assets, 'get').mockRejectedValue(deleted);
    await refreshLibrary(0);

    offer()?.action?.onClick();
    await vi.waitFor(() => expect(titles()).toContain('lecture'));
    const copy = useLibraryStore.getState().documents.find(({ title }) => title === 'lecture');
    expect(copy).toMatchObject({ kind: 'pdf', assetId: 'file', pageCount: 2 });
    expect(isStrokeSaved(guest, copy?.id ?? '')).toBe(true);
    // This page has never shown the file, so it cannot store it again, and says so.
    await vi.waitFor(() => expect(lastToast()?.message).toBe('The files of “lecture” are missing'));
  });
});

describe('connectWorkspace', () => {
  it('saves to the old repositories before it loads the new ones', async () => {
    draw(await open('notes'));
    await use(account);
    expect(isStrokeSaved(guest, 'notes')).toBe(true);
    expect(useLibraryStore.getState().documents.map(({ id }) => id)).toEqual(['homework']);
    expect(useSessionStore.getState().entries).toEqual({});
    expect(openDocumentIds(useEditorStore.getState().layout).size).toBe(0);
  });

  it('leaves open documents alone when only the lists changed', async () => {
    await use(account);
    const session = await open('homework');
    account.seed('imported');
    // An import announces the same account again.
    await use(account);
    expect(useLibraryStore.getState().documents).toHaveLength(2);
    expect(await open('homework')).toBe(session);
  });

  it('reports a failed load and recovers on the next attempt', async () => {
    account.isOffline = true;
    await use(account);
    expect(useLibraryStore.getState().status).toBe('failed');
    account.isOffline = false;
    await use(account);
    expect(useLibraryStore.getState().status).toBe('ready');
  });

  it('begins on the dashboard, with nothing opened or created', async () => {
    const empty = createMemoryRepositories('local');
    await use(empty);
    expect(usePlaceStore.getState().notebookId).toBeNull();
    expect(useLibraryStore.getState()).toMatchObject({ documents: [], folders: [] });
  });

  it('leaves the notebook of the user before', async () => {
    const math = await guest.workspace.createFolder({ name: 'Math', parentId: null });
    await refreshLibrary(0);
    openNotebook(math.id);
    await use(account);
    expect(usePlaceStore.getState().notebookId).toBeNull();
  });

  it('goes to the dashboard when the open notebook was deleted elsewhere', async () => {
    const math = await guest.workspace.createFolder({ name: 'Math', parentId: null });
    await refreshLibrary(0);
    openNotebook(math.id);
    await guest.workspace.deleteFolder(math.id);
    await refreshLibrary(0);
    expect(usePlaceStore.getState().notebookId).toBeNull();
  });
});

describe('signing out', () => {
  it('leaves nothing behind when the user has only looked around', async () => {
    await use(account);
    toast.info('One item in “homework” could not be read', { duration: Infinity });
    (await open('homework')).setCamera({ x: 5, y: 5, zoom: 2 });
    saveBeforeLeaving();
    // Without a session, the account accepts nothing any more.
    account.isOffline = true;
    await use(guest);
    expect(titles()).toEqual(['notes']);
    expect(notes()).toEqual([]);
    await vi.waitFor(() => expect(useToastStore.getState().toasts).toEqual([]));
  });

  it('asks before it keeps unsaved work in this browser', async () => {
    await use(account);
    draw(await open('homework'));
    account.isOffline = true;
    saveBeforeLeaving();
    expect(notes()).toHaveLength(1);
    await use(guest);

    expect(titles()).toEqual(['notes']);
    expect(notes()).toEqual([]);
    expect(offer()?.message).toBe('“homework” has changes that could not be saved');
    expect(hasOpenOffers()).toBe(true);

    offer()?.action?.onClick();
    await vi.waitFor(() => expect(titles()).toEqual(['notes', 'homework (unsaved copy)']));
    const copy = useLibraryStore.getState().documents.at(-1);
    // Which is why nobody but Ada will be offered to import it.
    expect(copy).toMatchObject({ accountId: 'ada' });
    expect(isStrokeSaved(guest, copy?.id ?? '')).toBe(true);
    expect(hasOpenOffers()).toBe(false);
  });

  it('never gives the work to the next person, and saves it once its owner is back', async () => {
    await use(account);
    draw(await open('homework'));
    account.isOffline = true;
    await use(guest);
    const offered = offer();
    await use(accountOf('bob'));
    // The message is on its way out, and its button does nothing any more.
    offered?.action?.onClick();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(offer()).toBeUndefined();
    expect(titles()).toEqual([]);
    expect(notes()).toEqual([]);

    account.isOffline = false;
    await use(account);
    await vi.waitFor(() => expect(isStrokeSaved(account, 'homework')).toBe(true));
    expect(notes()).toEqual([]);
  });

  it('does not give a copy to someone who signs in while it is being made', async () => {
    const bob = accountOf('bob');
    await use(account);
    const session = await open('homework');
    const picture = { ...STROKE, id: 'picture', type: 'image' as const, assetId: 'file' };
    session.scene.getState().execute(new AddElementsCommand([picture]));
    account.isOffline = true;
    await use(guest);
    let answer = () => {};
    vi.spyOn(guest.assets, 'get').mockImplementation(
      () => new Promise((resolve) => (answer = () => resolve(new Blob()))),
    );
    offer()?.action?.onClick();
    await use(bob);
    answer();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(bob.contents.size).toBe(0);
    // Nothing but the offer that was accepted.
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('does not take a document for deleted because the account is gone', async () => {
    await use(account);
    const session = await open('homework');
    draw(session);
    account.contents.delete('homework');
    active.repositories = guest;
    await session.flush();
    expect(offer()).toBeUndefined();
    await connectWorkspace();
    expect(offer()?.message).toBe('“homework” has changes that could not be saved');
  });

  it('offers what a closed page has noted and could not save', async () => {
    await use(account);
    leaveNote('homework', 'ada');
    account.isOffline = true;
    await use(guest);
    expect(notes()).toEqual([]);
    offer()?.action?.onClick();
    await vi.waitFor(() => expect(titles()).toContain('homework (unsaved copy)'));
    const copy = useLibraryStore.getState().documents.at(-1);
    expect(isStrokeSaved(guest, copy?.id ?? '')).toBe(true);
  });
});

describe('notes of closed pages', () => {
  it('are saved without opening their documents', async () => {
    leaveNote('homework', 'ada');
    await use(account);
    await vi.waitFor(() => expect(notes()).toEqual([]));
    expect(isStrokeSaved(account, 'homework')).toBe(true);
    expect(useSessionStore.getState().entries).toEqual({});
  });

  it('are offered when their document was deleted elsewhere', async () => {
    leaveNote('deleted', 'ada');
    await use(account);
    await vi.waitFor(() => expect(offer()).toBeDefined());
    expect(notes()).toEqual([]);
    offer()?.action?.onClick();
    await vi.waitFor(() => expect(titles()).toHaveLength(2));
    expect(isStrokeSaved(account, useLibraryStore.getState().documents.at(-1)?.id ?? '')).toBe(
      true,
    );
  });

  it.each([
    ['says whose it is', 'ada'],
    ['is from an earlier version', undefined],
  ])('are removed once the account is signed out, if the note %s', async (_, owner) => {
    leaveNote('homework', owner);
    await use(createMemoryRepositories('local'));
    await vi.waitFor(() => expect(notes()).toEqual([]));
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'Unsaved changes of an account were removed from this browser',
    );
    expect(offer()).toBeUndefined();
  });

  it('wait for an account that could only not be reached', async () => {
    active.session.error = new Error('offline');
    leaveNote('homework', 'ada');
    await use(createMemoryRepositories('local'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notes()).toHaveLength(1);
  });

  it('of the guest are left alone while someone is signed in', async () => {
    leaveNote('notes', null);
    await use(account);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notes()).toHaveLength(1);
    await use(guest);
    await vi.waitFor(() => expect(notes()).toEqual([]));
    expect(isStrokeSaved(guest, 'notes')).toBe(true);
  });
});

describe('library changes', () => {
  it('takes a rejected rename back', async () => {
    guest.isOffline = true;
    const item = {
      type: 'document',
      id: 'notes',
      name: 'notes',
      parentId: null,
      kind: 'draft',
    } as const;
    await expect(useLibraryStore.getState().rename(item, 'Sets')).rejects.toThrow();
    expect(useLibraryStore.getState().documents[0]?.title).toBe('notes');
  });
});
