import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useToastStore } from '@/shared/ui/toastStore';
import { openDocumentIds } from '../model/editorLayout';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { draft, folder } from '../testing/fixtures';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { createProposedDraft } from './createProposedDraft';

const active = vi.hoisted(() => ({ repositories: null as unknown }));

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => active.repositories,
}));
vi.mock('@/features/blocks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sizeBlock: async () => ({ width: 300, height: 120 }),
}));

const SUMMARY = {
  title: 'Summary',
  sections: [{ title: 'Rules', markdown: '$x^n$' }, { markdown: 'One example' }],
};
const toasts = () => useToastStore.getState().toasts;
const created = () => useLibraryStore.getState().documents.slice(1);
const openIds = () => [...openDocumentIds(useEditorStore.getState().layout)];

let repositories: MemoryRepositories;

beforeEach(() => {
  repositories = createMemoryRepositories('local');
  active.repositories = repositories;
  useLibraryStore.setState({
    status: 'ready',
    folders: [folder('Analysis')],
    documents: [draft('notes', 'Analysis')],
  });
  useToastStore.setState({ toasts: [] });
});

afterEach(() => useEditorStore.getState().retain(new Set()));

it('creates a draft in the same folder, one section below the other, and opens it', async () => {
  const isCreated = await createProposedDraft(SUMMARY, { documentId: 'notes', isAutomatic: false });
  expect(isCreated).toBe(true);
  const [document] = created();
  if (!document) throw new Error('There is no new document.');
  expect(document).toMatchObject({ title: 'Summary', folderId: 'Analysis', kind: 'draft' });
  expect(openIds()).toEqual([document.id]);

  const { scene } = await repositories.workspace.loadContent(document.id);
  const [first, second] = scene.order.map((id) => scene.elements[id]);
  expect(first).toMatchObject({ x: 0, y: 0, data: { title: 'Rules', markdown: '$x^n$' } });
  expect(second).toMatchObject({ x: 0, data: { markdown: 'One example' } });
  expect(second?.y).toBeGreaterThan(120);
});

it('leaves the user where they are with auto-accept, and says where the draft is', async () => {
  await createProposedDraft(SUMMARY, { documentId: 'notes', isAutomatic: true });
  expect(openIds()).toEqual([]);
  const [toast] = toasts();
  expect(toast?.message).toBe('Created “Summary”');
  expect(toast?.description).toContain('Analysis');
  toast?.action?.onClick();
  expect(openIds()).toEqual([created()[0]?.id]);
});

it('says why when it fails', async () => {
  vi.spyOn(repositories.workspace, 'createDocument').mockRejectedValue(new Error('Full'));
  const isCreated = await createProposedDraft(SUMMARY, { documentId: 'notes', isAutomatic: false });
  expect(isCreated).toBe(false);
  expect(toasts().map(({ tone }) => tone)).toEqual(['error']);
  expect(created()).toEqual([]);
});
