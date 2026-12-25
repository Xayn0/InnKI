import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderRecord } from '@/services/persistence';
import { useToastStore } from '@/shared/ui/toastStore';
import { openDocumentIds } from '../model/editorLayout';
import type { LibraryItem } from '../model/library';
import { useEditorStore } from '../state/editorStore';
import { useExplorerStore, visibleRows } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { usePanelStore } from '../state/panelStore';
import { usePlaceStore } from '../state/placeStore';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { moveItems } from './moveItems';

const persistence = vi.hoisted(() => ({ active: null as unknown as MemoryRepositories }));
vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => persistence.active,
}));

let math: FolderRecord;
let algebra: FolderRecord;
let archive: FolderRecord;

/** The notebook Math: Algebra (Matrices), Archive, Loose */
beforeEach(async () => {
  persistence.active = createMemoryRepositories('local');
  const { workspace } = persistence.active;
  math = await workspace.createFolder({ name: 'Math', parentId: null });
  algebra = await workspace.createFolder({ name: 'Algebra', parentId: math.id });
  archive = await workspace.createFolder({ name: 'Archive', parentId: math.id });
  persistence.active.seed('Matrices');
  persistence.active.seed('Loose');
  await workspace.updateDocumentMeta('Matrices', { folderId: algebra.id });
  await workspace.updateDocumentMeta('Loose', { folderId: math.id });
  await useLibraryStore.getState().reload();
  usePanelStore.setState({ expandedFolders: [algebra.id] });
  usePlaceStore.setState({ notebookId: math.id });
});

afterEach(() => {
  vi.restoreAllMocks();
  useToastStore.setState({ toasts: [] });
  useExplorerStore.getState().clear();
  useLibraryStore.setState({ folders: [], documents: [] });
});

const items = (...names: string[]): LibraryItem[] =>
  visibleRows()
    .map(({ item }) => item)
    .filter(({ name }) => names.includes(name));

const lastToast = () => useToastStore.getState().toasts.at(-1);

/** The folder of each document. The explorer has to show what is stored. */
async function places() {
  const stored = await persistence.active.workspace.listDocuments();
  const shown = useLibraryStore.getState().documents;
  const byId = (list: typeof stored) => Object.fromEntries(list.map((d) => [d.id, d.folderId]));
  expect(byId(shown)).toEqual(byId(stored));
  return byId(shown);
}

describe('moveItems', () => {
  it('moves items from different folders, and undo puts each back where it was', async () => {
    await moveItems(items('Matrices', 'Loose'), archive.id);
    expect(await places()).toEqual({ Matrices: archive.id, Loose: archive.id });
    expect(usePanelStore.getState().expandedFolders).toEqual([algebra.id]);
    expect(lastToast()?.message).toBe('Moved 2 items to “Archive”');

    lastToast()?.action?.onClick();
    await vi.waitFor(() => expect(lastToast()?.message).toBe('Moved 2 items back'));
    expect(await places()).toEqual({ Matrices: algebra.id, Loose: math.id });
  });

  it('says what did not move, and offers to undo the rest', async () => {
    const { workspace } = persistence.active;
    const update = workspace.updateDocumentMeta.bind(workspace);
    vi.spyOn(workspace, 'updateDocumentMeta').mockImplementation(async (id, patch) => {
      if (id === 'Loose') throw new Error('Out of space.');
      return update(id, patch);
    });

    await moveItems(items('Matrices', 'Loose'), archive.id);
    expect(await places()).toEqual({ Matrices: archive.id, Loose: math.id });
    expect(lastToast()).toMatchObject({ tone: 'error', message: 'Could not move 1 of 2 items' });
    expect(lastToast()?.description).toContain('Not moved: “Loose”.');

    lastToast()?.action?.onClick();
    await vi.waitFor(() => expect(lastToast()?.message).toBe('Moved “Matrices” back'));
    expect(await places()).toEqual({ Matrices: algebra.id, Loose: math.id });
  });

  it('puts everything back and offers no undo when nothing could be saved', async () => {
    persistence.active.isOffline = true;
    await moveItems(items('Matrices'), math.id);
    persistence.active.isOffline = false;
    expect(await places()).toEqual({ Matrices: algebra.id, Loose: math.id });
    expect(lastToast()).toMatchObject({ message: 'Could not move “Matrices”', action: undefined });
  });

  it('does nothing where a move makes no sense', async () => {
    await moveItems(items('Algebra'), algebra.id);
    await moveItems(items('Loose'), math.id);
    expect(lastToast()).toBeUndefined();
  });

  it('closes the tab of what moves to another notebook', async () => {
    const physics = await useLibraryStore.getState().createFolder('Physics', null);
    useEditorStore.getState().open('Matrices');
    useEditorStore.getState().open('Loose');
    await moveItems(items('Matrices'), physics.id);
    expect([...openDocumentIds(useEditorStore.getState().layout)]).toEqual(['Loose']);
  });
});
