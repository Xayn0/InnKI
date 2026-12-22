/** Records for tests. Ids double as names unless a name is given. */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';

const NOW = '2026-01-01T00:00:00.000Z';

export function folder(id: string, parentId: string | null = null, name = id): FolderRecord {
  return { id, parentId, name, createdAt: NOW, updatedAt: NOW };
}

export function draft(id: string, folderId: string | null = null, title = id): DocumentMeta {
  return { id, folderId, kind: 'draft', title, createdAt: NOW, updatedAt: NOW };
}
