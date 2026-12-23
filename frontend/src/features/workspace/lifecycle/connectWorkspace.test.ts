/** Sessions, autosave and switching accounts, tested together against in-memory repositories. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddElementsCommand, type StrokeElement } from '@/features/canvas';
import { useToastStore } from '@/shared/ui/toastStore';
import { createEditorLayout, openDocumentIds } from '../model/editorLayout';
import type { DocumentSession } from '../sessions/DocumentSession';
import {
  discardAllSessions,
  endUnusedSessions,
  openSession,
  useSessionStore,
} from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { connectWorkspace, refreshLibrary } from './connectWorkspace';

const active = vi.hoisted(() => ({ repositories: null as unknown }));

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/persistence')>()),
  getRepositories: () => active.repositories,
}));

// jsdom has no layout to measure.
vi.mock('@/features/blocks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/blocks')>()),
  measureBlock: async (_data: unknown, width: number) => ({ width, height: 200 }),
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

function closeTab(documentId: string): void {
  useEditorStore.getState().close({ groupId: 'group-1', documentId });
  endUnusedSessions();
}

const isStrokeSaved = (repositories: MemoryRepositories, documentId: string) =>
  repositories.contents.get(documentId)?.scene.order.includes(STROKE.id) ?? false;

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('innki.welcomed', 'true');
  guest = createMemoryRepositories('local');
  account = createMemoryRepositories('cloud');
  guest.seed('notes');
  account.seed('homework');
  await use(guest);
});

afterEach(() => {
  discardAllSessions();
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

  it('keeps changes that could not be saved as a separate draft', async () => {
    await use(account);
    draw(await open('homework'));
    account.isOffline = true;
    await use(guest);

    const copy = useLibraryStore
      .getState()
      .documents.find(({ title }) => title === 'homework (unsaved copy)');
    expect(copy).toBeDefined();
    expect(isStrokeSaved(guest, copy?.id ?? '')).toBe(true);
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

  it('starts a first-time visitor in the example, and only once', async () => {
    localStorage.clear();
    const empty = createMemoryRepositories('local');
    await use(empty);
    expect(useLibraryStore.getState().documents.map(({ title }) => title)).toEqual([
      'Subsets of S',
    ]);
    expect(openDocumentIds(useEditorStore.getState().layout).size).toBe(1);

    await use(account);
    await use(empty);
    expect(openDocumentIds(useEditorStore.getState().layout).size).toBe(1);

    await use(createMemoryRepositories('local'));
    expect(useLibraryStore.getState().documents).toEqual([]);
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
