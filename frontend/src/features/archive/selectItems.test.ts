import { describe, expect, it } from 'vitest';
import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { selectForArchive } from './selectItems';

const DATES = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };

const folder = (id: string, name: string, parentId: string | null = null): FolderRecord => ({
  id,
  name,
  parentId,
  ...DATES,
});

const doc = (id: string, title: string, folderId: string | null = null): DocumentMeta => ({
  id,
  title,
  folderId,
  kind: 'draft',
  ...DATES,
});

describe('selectForArchive', () => {
  const folders = [
    folder('f-outer', 'Outer'),
    folder('f-inner', 'Inner', 'f-outer'),
    folder('f-leaf', 'Leaf', 'f-inner'),
    folder('f-other', 'Other'),
  ];
  const docs = [
    doc('d-outer', 'Outer Doc', 'f-outer'),
    doc('d-inner', 'Inner Doc', 'f-inner'),
    doc('d-leaf', 'Leaf Doc', 'f-leaf'),
    doc('d-other', 'Other Doc', 'f-other'),
    doc('d-root', 'Root Doc', null),
  ];

  it('deduplicates nested selected folders and documents inside them', () => {
    const selected = selectForArchive(folders, docs, {
      folderIds: ['f-inner', 'f-leaf'],
      documentIds: ['d-leaf', 'd-other'],
    });

    expect(selected.folders.map(({ id, parentId }) => ({ id, parentId }))).toEqual([
      { id: 'f-inner', parentId: null },
      { id: 'f-leaf', parentId: 'f-inner' },
    ]);
    expect(selected.documents.map(({ id, folderId }) => ({ id, folderId }))).toEqual([
      { id: 'd-inner', folderId: 'f-inner' },
      { id: 'd-leaf', folderId: 'f-leaf' },
      { id: 'd-other', folderId: null },
    ]);
  });

  it('returns everything when no selection is given', () => {
    const selected = selectForArchive(folders, docs);
    expect(selected.folders).toHaveLength(folders.length);
    expect(selected.documents).toHaveLength(docs.length);
  });
});
