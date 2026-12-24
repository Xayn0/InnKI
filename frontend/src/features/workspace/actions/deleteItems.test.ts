/** What the user is told and asked when something is deleted. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useToastStore } from '@/shared/ui/toastStore';
import type { LibraryItem } from '../model/library';
import { useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { deleteForGood, deleteItems } from './deleteItems';

const active = vi.hoisted(() => ({ repositories: null as unknown }));

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => active.repositories,
}));

const itemOf = (id: string): LibraryItem => ({
  type: 'document',
  kind: 'draft',
  id,
  name: id,
  parentId: null,
});

let repositories: MemoryRepositories;

const listed = () => useLibraryStore.getState().documents.map(({ id }) => id);
const messages = () => useToastStore.getState().toasts.map(({ message }) => message);
const dialog = () => useUiStore.getState().dialog;

beforeEach(async () => {
  repositories = createMemoryRepositories('local');
  repositories.seed('Sets');
  repositories.seed('Proofs');
  active.repositories = repositories;
  await useLibraryStore.getState().reload();
});

afterEach(() => {
  useToastStore.setState({ toasts: [] });
  useUiStore.setState({ dialog: null });
});

it('moves documents to Recently deleted', async () => {
  await deleteItems([itemOf('Sets')]);
  expect(listed()).toEqual(['Proofs']);
  expect(repositories.deleted.documents).toMatchObject([{ id: 'Sets' }]);
  expect(messages()).toEqual(['Deleted “Sets”']);
  expect(dialog()).toBeNull();
});

it('deletes nothing that cannot be kept, and asks first', async () => {
  repositories.isHistoryUnavailable = true;
  await deleteItems([itemOf('Sets'), itemOf('Proofs')]);
  expect(listed()).toEqual(['Sets', 'Proofs']);
  expect(repositories.contents.size).toBe(2);
  expect(messages()).toEqual([]);
  expect(dialog()).toMatchObject({
    type: 'delete',
    items: [{ id: 'Sets' }, { id: 'Proofs' }],
    whyForGood: 'No room.',
  });

  await deleteForGood([itemOf('Sets')]);
  expect(listed()).toEqual(['Proofs']);
  expect(repositories.deleted.documents).toEqual([]);
  expect(messages()).toEqual(['Permanently deleted “Sets”']);
});

it('says so when deleting fails', async () => {
  repositories.isOffline = true;
  await deleteItems([itemOf('Sets')]);
  expect(listed()).toEqual(['Sets', 'Proofs']);
  expect(messages()).toEqual(['Could not delete “Sets”']);
  expect(dialog()).toBeNull();
});

it('does not ask the next user about the documents of the one before', async () => {
  repositories.isHistoryUnavailable = true;
  const deletion = deleteItems([itemOf('Sets')]);
  active.repositories = createMemoryRepositories('local');
  await deletion;
  expect(dialog()).toBeNull();
});
