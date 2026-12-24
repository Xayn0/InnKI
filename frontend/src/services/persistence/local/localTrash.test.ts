import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS } from '../lib/retention';
import { chatMessage, contentWith, createTestRepositories, imageElement } from '../testFixtures';
import type { CreateDocumentInput } from '../types';
import type { LocalRepositories } from './createLocalRepositories';

const NOTHING = { folders: [], documents: [] };

let now: number;
let repositories: LocalRepositories;

beforeEach(() => {
  now = Date.parse('2026-12-24T12:00:00.000Z');
  repositories = createTestRepositories(undefined, () => now);
});

function draft(overrides: Partial<CreateDocumentInput> = {}): CreateDocumentInput {
  return { kind: 'draft', title: 'Draft', folderId: null, content: contentWith([]), ...overrides };
}

async function pdf(overrides: Partial<CreateDocumentInput> = {}): Promise<CreateDocumentInput> {
  const file = new Blob(['%PDF']);
  const assetId = await repositories.assets.put(file, { contentType: 'application/pdf' });
  return draft({ kind: 'pdf', title: 'Sheet', assetId, pageCount: 2, ...overrides });
}

const isStored = (file: string | undefined) =>
  repositories.assets.get(file ?? '').then(
    () => true,
    () => false,
  );

describe('a document', () => {
  it('comes back complete, with its conversation, its file and its versions', async () => {
    const { workspace, history } = repositories;
    const folder = await workspace.createFolder({ name: 'Algebra', parentId: null });
    const content = contentWith([], [chatMessage('m', '2026-12-24T10:00:00Z')]);
    const input = await pdf({ folderId: folder.id, content });
    const { id } = await workspace.createDocument(input);
    await history.saveVersion({ documentId: id, reason: 'open', scene: content.scene });

    await history.trashDocument(id);
    expect(await workspace.listDocuments()).toEqual([]);
    expect(await isStored(input.assetId)).toBe(true);
    expect((await history.listDeleted()).documents).toMatchObject([
      { id, title: 'Sheet', folderId: folder.id, rootFolderId: null },
    ]);

    expect(await history.restoreDeleted(id)).toEqual([id]);
    const { content: _content, ...meta } = input;
    expect(await workspace.listDocuments()).toMatchObject([meta]);
    expect(await workspace.loadContent(id)).toEqual(content);
    expect(await history.listVersions(id)).toHaveLength(1);
    expect(await history.listDeleted()).toEqual(NOTHING);
  });

  it('comes back on the top level when its folder is gone', async () => {
    const { workspace, history } = repositories;
    const folder = await workspace.createFolder({ name: 'Gone', parentId: null });
    const { id } = await workspace.createDocument(draft({ folderId: folder.id }));
    await history.trashDocument(id);
    await workspace.deleteFolder(folder.id);
    await history.restoreDeleted(id);
    expect(await workspace.listDocuments()).toMatchObject([{ id, folderId: null }]);
  });

  it('never replaces one that has the same id by now', async () => {
    const { workspace, history } = repositories;
    const { id } = await workspace.createDocument(draft({ title: 'Older' }));
    await history.trashDocument(id);
    await workspace.createDocument(draft({ id, title: 'Newer' }));
    await history.restoreDeleted(id);
    const titles = (await workspace.listDocuments()).map(({ title }) => title);
    expect(titles.toSorted()).toEqual(['Newer', 'Older']);
  });

  it('stays where it is when the browser is full', async () => {
    const { workspace, history } = repositories;
    const document = await workspace.createDocument(draft());
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    await expect(history.trashDocument(document.id)).rejects.toMatchObject({ code: 'unavailable' });
    put.mockRestore();
    expect(await workspace.listDocuments()).toEqual([document]);
    expect(await history.listDeleted()).toEqual(NOTHING);
  });
});

describe('a folder', () => {
  it('comes back with everything in it', async () => {
    const { workspace, history } = repositories;
    const math = await workspace.createFolder({ name: 'Math', parentId: null });
    const proofs = await workspace.createFolder({ name: 'Proofs', parentId: math.id });
    const { id } = await workspace.createDocument(draft({ folderId: proofs.id }));

    await history.trashFolder(math.id);
    expect(await workspace.listFolders()).toEqual([]);
    expect(await workspace.listDocuments()).toEqual([]);

    expect(await history.restoreDeleted(math.id)).toEqual([id]);
    expect(await workspace.listFolders()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: math.id, name: 'Math', parentId: null }),
        expect.objectContaining({ id: proofs.id, name: 'Proofs', parentId: math.id }),
      ]),
    );
    expect(await workspace.listDocuments()).toMatchObject([{ id, folderId: proofs.id }]);
    expect(await history.listDeleted()).toEqual(NOTHING);
  });

  it('comes back into the folder it was in', async () => {
    const { workspace, history } = repositories;
    const math = await workspace.createFolder({ name: 'Math', parentId: null });
    const proofs = await workspace.createFolder({ name: 'Proofs', parentId: math.id });
    const { id } = await workspace.createDocument(draft({ folderId: proofs.id }));
    await history.trashFolder(proofs.id);
    await history.restoreDeleted(proofs.id);
    expect(await workspace.listFolders()).toContainEqual(
      expect.objectContaining({ id: proofs.id, parentId: math.id }),
    );
    expect(await workspace.listDocuments()).toMatchObject([{ id, folderId: proofs.id }]);
  });
});

describe('deleting for good', () => {
  it('takes the file and the versions along, but leaves what others use', async () => {
    const { workspace, history, assets } = repositories;
    const { id: folderId } = await workspace.createFolder({ name: 'Math', parentId: null });
    const input = await pdf({ folderId });
    const { id } = await workspace.createDocument(input);
    const picture = await assets.put(new Blob(['image']), { contentType: 'image/png' });
    const { scene } = contentWith([imageElement('i', picture), imageElement('j', 'missing')]);
    await history.saveVersion({ documentId: id, reason: 'open', scene });
    const shared = await pdf();
    await workspace.createDocument(shared);
    await workspace.createDocument({ ...shared, folderId });

    await history.trashFolder(folderId);
    await history.purgeDeleted(folderId);
    expect(await history.listDeleted()).toEqual(NOTHING);
    expect(await history.listVersions(id)).toEqual([]);
    expect(await isStored(input.assetId)).toBe(false);
    expect(await isStored(picture)).toBe(false);
    expect(await isStored(shared.assetId)).toBe(true);
  });

  it('happens by itself after 30 days', async () => {
    const { workspace, history } = repositories;
    const input = await pdf();
    const { id } = await workspace.createDocument(input);
    await history.saveVersion({ documentId: id, reason: 'open', scene: contentWith([]).scene });
    await history.trashDocument(id);

    now += 29 * DAY_MS;
    await history.purgeExpired();
    expect((await history.listDeleted()).documents).toHaveLength(1);
    expect(await isStored(input.assetId)).toBe(true);

    now += 2 * DAY_MS;
    expect(await history.listDeleted()).toEqual(NOTHING);
    await history.purgeExpired();
    expect(await history.listVersions(id)).toEqual([]);
    expect(await isStored(input.assetId)).toBe(false);
  });
});

describe('unsaved work of an account that is kept in this browser', () => {
  const offeredTo = async (accountId: string) =>
    (await repositories.workspace.listDocumentsFor(accountId)).map(({ title }) => title).sort();

  it('still belongs to that account after it was deleted and restored', async () => {
    const { workspace, history } = repositories;
    const { id: folderId } = await workspace.createFolder({ name: 'Algebra', parentId: null });
    const alone = await workspace.createDocument(draft({ title: 'Alone', accountId: 'ada' }));
    await workspace.createDocument(draft({ title: 'In a folder', accountId: 'ada', folderId }));
    await history.trashDocument(alone.id);
    await history.trashFolder(folderId);
    await history.restoreDeleted(alone.id);
    await history.restoreDeleted(folderId);
    expect(await offeredTo('bob')).toEqual([]);
    expect(await offeredTo('ada')).toEqual(['Alone', 'In a folder']);
  });

  it('still belongs to that account when an earlier version becomes a document', async () => {
    const { workspace } = repositories;
    const { id } = await workspace.createDocument(draft({ title: 'Notes', accountId: 'ada' }));
    await workspace.createDocument(draft({ title: 'Notes (copy)', copyOf: id }));
    expect(await offeredTo('bob')).toEqual([]);
    expect(await offeredTo('ada')).toHaveLength(2);
  });
});
