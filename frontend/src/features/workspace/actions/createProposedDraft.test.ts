import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StrokeElement } from '@/features/canvas/model/types';
import { useToastStore } from '@/shared/ui/toastStore';
import { openDocumentIds } from '../model/editorLayout';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { draft, folder } from '../testing/fixtures';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { createProposedDraft } from './createProposedDraft';

const active = vi.hoisted(() => ({ repositories: null as unknown }));
const writeByHandMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => active.repositories,
}));
vi.mock('@/features/blocks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sizeBlock: async () => ({ width: 300, height: 120 }),
}));
vi.mock('@/features/handwriting', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  writeByHand: writeByHandMock,
}));

function fakeStroke(id: string): StrokeElement {
  return {
    id,
    type: 'stroke',
    tool: 'pen',
    color: 'ink.default',
    size: 2.5,
    simulatePressure: false,
    author: 'user',
    createdAt: 0,
    x: 0,
    y: 0,
    width: 40,
    height: 20,
    points: [0, 0, 0.5, 40, 20, 0.5],
  };
}

const SUMMARY = {
  style: 'typed' as const,
  title: 'Summary',
  sections: [{ title: 'Rules', markdown: '$x^n$' }, { markdown: 'One example' }],
};
const toasts = () => useToastStore.getState().toasts;
const created = () => useLibraryStore.getState().documents.slice(1);
const openIds = () => [...openDocumentIds(useEditorStore.getState().layout)];

let repositories: MemoryRepositories;
let strokeCounter = 0;

beforeEach(() => {
  strokeCounter = 0;
  writeByHandMock.mockReset();
  writeByHandMock.mockImplementation(async () => ({
    strokes: [fakeStroke(`hs-${++strokeCounter}`)],
    size: { width: 240, height: 100 },
  }));
  repositories = createMemoryRepositories('local');
  active.repositories = repositories;
  useLibraryStore.setState({
    status: 'ready',
    folders: [folder('Analysis'), folder('Sheets', 'Analysis')],
    documents: [draft('notes', 'Sheets')],
  });
  useToastStore.setState({ toasts: [] });
});

afterEach(() => useEditorStore.getState().retain(new Set()));

it('creates a draft in the same folder, one section below the other, and opens it', async () => {
  const isCreated = await createProposedDraft(SUMMARY, { documentId: 'notes', isAutomatic: false });
  expect(isCreated).toBe(true);
  const [document] = created();
  if (!document) throw new Error('There is no new document.');
  expect(document).toMatchObject({ title: 'Summary', folderId: 'Sheets', kind: 'draft' });
  expect(openIds()).toEqual([document.id]);

  const { scene } = await repositories.workspace.loadContent(document.id);
  const [first, second] = scene.order.map((id) => scene.elements[id]);
  expect(first).toMatchObject({ x: 48, y: 48, data: { title: 'Rules', markdown: '$x^n$' } });
  expect(second).toMatchObject({ x: 48, data: { markdown: 'One example' } });
  expect(second?.y).toBeGreaterThan(120);
  expect(writeByHandMock).not.toHaveBeenCalled();
});

it('writes each section by hand when requested, with distinct groups', async () => {
  const isCreated = await createProposedDraft(
    { ...SUMMARY, style: 'handwriting' },
    { documentId: 'notes', isAutomatic: false },
  );
  expect(isCreated).toBe(true);
  expect(writeByHandMock).toHaveBeenCalledTimes(2);
  const [document] = created();
  if (!document) throw new Error('There is no new document.');
  const { scene } = await repositories.workspace.loadContent(document.id);
  const [first, second] = scene.order.map((id) => scene.elements[id]);
  if (first?.type !== 'stroke' || second?.type !== 'stroke') {
    throw new Error('Expected handwritten stroke elements.');
  }
  expect(first).toMatchObject({ author: 'ai', y: 48 });
  expect(second).toMatchObject({ author: 'ai' });
  expect(second.y).toBeGreaterThan(100);
  expect(first.groupId).toBeTruthy();
  expect(second.groupId).toBeTruthy();
  expect(second.groupId).not.toBe(first.groupId);
});

it('falls back to typed blocks when handwriting returns no strokes', async () => {
  writeByHandMock.mockResolvedValue({ strokes: [], size: { width: 0, height: 0 } });
  const isCreated = await createProposedDraft(
    { ...SUMMARY, style: 'handwriting' },
    { documentId: 'notes', isAutomatic: false },
  );
  expect(isCreated).toBe(true);
  const [document] = created();
  if (!document) throw new Error('There is no new document.');
  const { scene } = await repositories.workspace.loadContent(document.id);
  const elements = scene.order.map((id) => scene.elements[id]);
  expect(elements.every((element) => element?.type === 'block')).toBe(true);
});

it('leaves the user where they are with auto-accept, and says where the draft is', async () => {
  await createProposedDraft(SUMMARY, { documentId: 'notes', isAutomatic: true });
  expect(openIds()).toEqual([]);
  const [toast] = toasts();
  expect(toast?.message).toBe('Created “Summary”');
  expect(toast?.description).toContain('Sheets');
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
