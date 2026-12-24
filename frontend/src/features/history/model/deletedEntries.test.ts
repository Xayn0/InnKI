import { expect, it } from 'vitest';
import type { DeletedDocument, DeletedFolder } from '@/services/persistence';
import { toEntries } from './deletedEntries';

const at = (hour: string) => `2026-12-24T${hour}:00:00.000Z`;
const folder = (id: string, rootFolderId: string, hour: string): DeletedFolder => ({
  id,
  rootFolderId,
  name: id,
  deletedAt: at(hour),
});
const document = (id: string, rootFolderId: string | null, hour: string): DeletedDocument => ({
  id,
  rootFolderId,
  folderId: rootFolderId,
  kind: 'draft',
  title: id,
  deletedAt: at(hour),
});

it('makes one entry of what was deleted together, newest first', () => {
  const entries = toEntries({
    folders: [folder('Math', 'Math', '10'), folder('Proofs', 'Math', '10')],
    documents: [
      document('Older', null, '09'),
      document('Sets', 'Math', '10'),
      document('Newer', null, '11'),
      document('Lost', 'a folder that is not there', '08'),
    ],
  });
  expect(entries.map(({ name }) => name)).toEqual(['Newer', 'Math', 'Older', 'Lost']);
  expect(entries[1]).toMatchObject({ type: 'folder', documents: [{ title: 'Sets' }] });
});
