/** Records for tests. Ids double as names unless a name is given. */
import type { StrokeElement } from '@/features/canvas/model/types';
import type { DocumentMeta, FolderRecord } from '@/services/persistence';

const NOW = '2026-01-01T00:00:00.000Z';

export function folder(id: string, parentId: string | null = null, name = id): FolderRecord {
  return { id, parentId, name, createdAt: NOW, updatedAt: NOW };
}

export function draft(id: string, folderId: string | null = null, title = id): DocumentMeta {
  return { id, folderId, kind: 'draft', title, createdAt: NOW, updatedAt: NOW };
}

export function stroke(id: string): StrokeElement {
  return {
    id,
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
}
