import { describe, expect, it } from 'vitest';
import { contentWith } from '../testFixtures';
import {
  toAssetReferences,
  toDocumentInsert,
  toDocumentMeta,
  toFolder,
  toStudySession,
  toStudyUpdate,
} from './rows';

const timestamps = {
  created_at: '2026-01-02T03:04:05.123456+00:00',
  updated_at: '2026-01-02T05:04:05+02:00',
};

describe('row mapping', () => {
  it('maps a folder row', () => {
    expect(toFolder({ id: 'f', parent_id: null, name: 'Algebra', ...timestamps })).toEqual({
      id: 'f',
      parentId: null,
      name: 'Algebra',
      createdAt: '2026-01-02T03:04:05.123Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('maps a document row and leaves out what a draft does not have', () => {
    const row = { id: 'd', folder_id: 'f', kind: 'draft', title: 'Sets', ...timestamps };
    expect(toDocumentMeta({ ...row, asset_id: null, page_count: null })).toEqual({
      id: 'd',
      folderId: 'f',
      kind: 'draft',
      title: 'Sets',
      createdAt: '2026-01-02T03:04:05.123Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('maps a new PDF document to an insert', () => {
    const content = contentWith([]);
    const input = { id: 'd', kind: 'pdf', title: 'Sheet 1', folderId: null } as const;
    expect(toDocumentInsert({ ...input, assetId: 'file', pageCount: 3, content })).toEqual({
      id: 'd',
      kind: 'pdf',
      title: 'Sheet 1',
      folder_id: null,
      asset_id: 'file',
      page_count: 3,
      content,
    });
  });

  it('maps a study session there and back', () => {
    const row = {
      id: 's',
      notebook_id: 'f',
      title: 'Sets',
      plan: 'pomodoro',
      starts_at: '2026-01-02T03:04:05+00:00',
      planned_minutes: 60,
      goals: [{ text: 'Sheet 3', isReached: null, note: '' }],
      studied_seconds: 90,
      reviewed_at: null,
    };
    const session = toStudySession(row);
    expect(session).toMatchObject({ notebookId: 'f', plannedMinutes: 60, studiedSeconds: 90 });
    const { id: _id, studied_seconds: _seconds, ...columns } = row;
    expect(toStudyUpdate(session)).toEqual({ ...columns, starts_at: '2026-01-02T03:04:05.000Z' });
    // What is not in a patch must not be overwritten.
    expect(JSON.stringify(toStudyUpdate({ reviewedAt: null }))).toBe('{"reviewed_at":null}');
  });

  it('maps asset references', () => {
    expect(toAssetReferences({ asset_id: 'file', scene_asset_ids: ['file', 'image'] })).toEqual({
      assetId: 'file',
      sceneAssetIds: ['file', 'image'],
    });
  });
});
