import { describe, expect, it } from 'vitest';
import { parentsFirst, subtreeIds } from './folderTree';

const folders = [
  { id: 'grandchild', parentId: 'child' },
  { id: 'child', parentId: 'root' },
  { id: 'other', parentId: null },
  { id: 'root', parentId: null },
];

describe('subtreeIds', () => {
  it('returns the folder and everything below it', () => {
    expect([...subtreeIds(folders, 'root')]).toEqual(['root', 'child', 'grandchild']);
  });
});

describe('parentsFirst', () => {
  it('orders parents before their children', () => {
    const ids = parentsFirst(folders).map((folder) => folder.id);
    expect(ids).toEqual(['other', 'root', 'child', 'grandchild']);
  });

  it('keeps folders whose parent is missing', () => {
    const ids = parentsFirst(folders.filter(({ id }) => id !== 'root')).map(({ id }) => id);
    expect(ids).toEqual(['child', 'grandchild', 'other']);
  });
});
