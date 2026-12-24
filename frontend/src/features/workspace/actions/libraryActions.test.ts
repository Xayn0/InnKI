/** What happens to work that is still going on when another person takes over the browser. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEmptyScene } from '@/features/canvas/model/types';
import { useToastStore } from '@/shared/ui/toastStore';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { addDraft, uploadPdfs } from './libraryActions';

const active = vi.hoisted(() => ({ repositories: null as unknown }));
const importPdf = vi.hoisted(() => vi.fn());

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => active.repositories,
}));
vi.mock('@/features/pdf', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  importPdf,
}));

let guest: MemoryRepositories;

const signOut = () => {
  active.repositories = guest;
};

beforeEach(() => {
  guest = createMemoryRepositories('local');
  active.repositories = Object.assign(createMemoryRepositories('cloud'), { accountId: 'ada' });
});

afterEach(() => {
  useToastStore.setState({ toasts: [] });
});

it('does not give a PDF to whoever is there when its upload is done, and does not name it', async () => {
  importPdf.mockImplementationOnce(async () => {
    signOut();
    return { assetId: 'file', title: 'Medical report', pageCount: 1, scene: createEmptyScene() };
  });
  await uploadPdfs([new File([], 'Medical report.pdf')]);
  expect(await guest.workspace.listDocuments()).toEqual([]);
  expect(useToastStore.getState().toasts).toMatchObject([{ message: 'A PDF was not added' }]);
});

it('does not give a draft to whoever is there when it is written', async () => {
  const draft = await addDraft('Summary', null, async () => {
    signOut();
    return createEmptyScene();
  });
  expect(draft).toBeNull();
  expect(await guest.workspace.listDocuments()).toEqual([]);
});
