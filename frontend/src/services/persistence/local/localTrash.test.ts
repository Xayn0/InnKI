import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalRepositories } from '../importLocalDocuments';
import { DAY_MS, MIN_AUTO_INTERVAL_MS } from '../lib/versionRetention';
import {
  chatMessage,
  contentWith,
  createTestRepositories,
  imageElement,
  textElement,
} from '../testFixtures';
import type { CreateDocumentInput } from '../types';

let nowMs: number;
let repositories: LocalRepositories;
let databaseName: string;

beforeEach(() => {
  nowMs = Date.parse('2026-12-24T12:00:00.000Z');
  databaseName = crypto.randomUUID();
  repositories = createTestRepositories(databaseName, () => nowMs);
});

function draft(overrides: Partial<CreateDocumentInput> = {}): CreateDocumentInput {
  return { kind: 'draft', title: 'Draft', folderId: null, content: contentWith([]), ...overrides };
}

function storeFile(text = '%PDF'): Promise<string> {
  return repositories.assets.put(new Blob([text]), { contentType: 'application/pdf' });
}

describe('unsaved work of an account that is kept in this browser', () => {
  const offeredTo = async (accountId: string) =>
    (await repositories.workspace.listDocumentsFor(accountId)).map(({ title }) => title);

  it('still belongs to that account after it was deleted and restored', async () => {
    const { workspace, history } = repositories;
    const folder = await workspace.createFolder({ name: 'Algebra', parentId: null });
    const alone = await workspace.createDocument(draft({ title: 'Alone', accountId: 'ada' }));
    await workspace.createDocument(
      draft({ title: 'In a folder', accountId: 'ada', folderId: folder.id }),
    );
    await history.trashDocument(alone.id);
    await history.trashFolder(folder.id);
    await history.restoreDocument(alone.id);
    await history.restoreFolder(folder.id);
    expect(await offeredTo('bob')).toEqual([]);
    expect((await offeredTo('ada')).sort()).toEqual(['Alone', 'In a folder']);
  });

  it('still belongs to that account when an earlier version becomes a document', async () => {
    const { workspace } = repositories;
    const { id } = await workspace.createDocument(draft({ title: 'Notes', accountId: 'ada' }));
    await workspace.createDocument(draft({ title: 'Notes (copy)', copyOf: id }));
    expect(await offeredTo('bob')).toEqual([]);
    expect(await offeredTo('ada')).toHaveLength(2);
  });
});

describe('version history', () => {
  it('stores distinct versions, skips duplicates, and throttles auto versions to 10 minutes', async () => {
    const { workspace, history } = repositories;
    const { id } = await workspace.createDocument(draft());
    const scene0 = contentWith([]).scene;
    const scene1 = contentWith([textElement('a')]).scene;
    const scene2 = contentWith([textElement('a'), textElement('b')]).scene;

    const v0 = await history.saveVersion({ documentId: id, reason: 'open', scene: scene0 });
    expect(v0).not.toBeNull();
    // Identical state is not stored twice.
    expect(await history.saveVersion({ documentId: id, reason: 'open', scene: scene0 })).toBeNull();
    // Auto save within 10 minutes is skipped.
    nowMs += 5 * 60 * 1000;
    expect(await history.saveVersion({ documentId: id, reason: 'auto', scene: scene1 })).toBeNull();
    // Before-restore always records (as long as state is new).
    const v1 = await history.saveVersion({
      documentId: id,
      reason: 'before-restore',
      scene: scene1,
    });
    expect(v1).not.toBeNull();
    // After 10 minutes, auto saves again.
    nowMs += MIN_AUTO_INTERVAL_MS;
    const v2 = await history.saveVersion({ documentId: id, reason: 'auto', scene: scene2 });
    expect(v2).not.toBeNull();

    const list = await history.listVersions(id);
    expect(list.map((v) => v.reason)).toEqual(['auto', 'before-restore', 'open']);
    if (!v1) throw new Error('Expected before-restore version');
    expect((await history.loadVersion(v1.id)).scene).toEqual(scene1);
  });

  it('keeps an image used only by an old version until that version is deleted', async () => {
    const { workspace, assets, history } = repositories;
    const assetId = await storeFile('img-bytes');
    const withImage = contentWith([imageElement('i1', assetId)]);
    const { id } = await workspace.createDocument(draft({ content: withImage }));

    const saved = await history.saveVersion({
      documentId: id,
      reason: 'open',
      scene: withImage.scene,
    });
    // User erases the image from the live document and deletes the document directly.
    await workspace.saveContent(id, contentWith([]));
    await workspace.deleteDocument(id);

    // Still referenced by the stored version, so the file must remain.
    expect(await (await assets.get(assetId)).text()).toBe('img-bytes');

    // Deleting the version releases the file.
    if (!saved) throw new Error('Expected saved version');
    await history.deleteVersion(saved.id);
    await expect(assets.get(assetId)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('thins older versions and drops files only referenced by pruned versions', async () => {
    const { workspace, assets, history } = repositories;
    const oldAsset = await storeFile('old-img');
    const keptAsset = await storeFile('kept-img');
    const { id } = await workspace.createDocument(draft());

    // Two versions on the same day, 3 days ago: the earlier one should be thinned out.
    nowMs -= 3 * DAY_MS;
    await history.saveVersion({
      documentId: id,
      reason: 'open',
      scene: contentWith([imageElement('old', oldAsset)]).scene,
    });
    nowMs += 2 * 60 * 60 * 1000;
    await history.saveVersion({
      documentId: id,
      reason: 'auto',
      scene: contentWith([imageElement('kept', keptAsset)]).scene,
    });

    // Advance to today and save a new version, which triggers thinning.
    nowMs += 3 * DAY_MS;
    await history.saveVersion({
      documentId: id,
      reason: 'auto',
      scene: contentWith([textElement('today')]).scene,
    });

    const versions = await history.listVersions(id);
    expect(versions).toHaveLength(2);
    await expect(assets.get(oldAsset)).rejects.toMatchObject({ code: 'not-found' });
    expect(await (await assets.get(keptAsset)).text()).toBe('kept-img');
  });
});

describe('Recently deleted', () => {
  it('moves a document to Recently deleted with its conversation and restores it to its folder', async () => {
    const { workspace, assets, history } = repositories;
    const folder = await workspace.createFolder({ name: 'Algebra', parentId: null });
    const pdfId = await storeFile('pdf-data');
    const content = contentWith(
      [imageElement('p', pdfId)],
      [chatMessage('m1', '2026-12-24T10:00:00Z')],
    );
    const doc = await workspace.createDocument(
      draft({
        kind: 'pdf',
        title: 'Sheet 1',
        folderId: folder.id,
        assetId: pdfId,
        pageCount: 1,
        content,
      }),
    );
    await history.saveVersion({ documentId: doc.id, reason: 'open', scene: content.scene });

    await history.trashDocument(doc.id);

    expect(await workspace.listDocuments()).toEqual([]);
    // File stays available while in Recently deleted.
    expect(await (await assets.get(pdfId)).text()).toBe('pdf-data');
    const deleted = await history.listDeleted();
    expect(deleted.documents).toMatchObject([
      { id: doc.id, title: 'Sheet 1', folderId: folder.id },
    ]);

    const restored = await history.restoreDocument(doc.id);
    expect(restored).toMatchObject({ id: doc.id, title: 'Sheet 1', folderId: folder.id });
    expect(await workspace.loadContent(doc.id)).toEqual(content);
    // Version history stayed attached across soft delete + restore.
    expect(await history.listVersions(doc.id)).toHaveLength(1);
    expect((await history.listDeleted()).documents).toEqual([]);
  });

  it('restores a deleted document to the top level when its original folder is gone', async () => {
    const { workspace, history } = repositories;
    const folder = await workspace.createFolder({ name: 'Gone', parentId: null });
    const doc = await workspace.createDocument(draft({ title: 'Orphan', folderId: folder.id }));

    await history.trashDocument(doc.id);
    await workspace.deleteFolder(folder.id);

    const restored = await history.restoreDocument(doc.id);
    expect(restored.folderId).toBeNull();
  });

  it('trashes and restores a folder subtree with its documents, and deletes files on permanent removal', async () => {
    const { workspace, assets, history } = repositories;
    const parent = await workspace.createFolder({ name: 'Math', parentId: null });
    const child = await workspace.createFolder({ name: 'Proofs', parentId: parent.id });
    const fileId = await storeFile('proof-pdf');
    const doc = await workspace.createDocument(
      draft({ kind: 'pdf', title: 'Induction', folderId: child.id, assetId: fileId, pageCount: 2 }),
    );

    const trashedIds = await history.trashFolder(parent.id);
    expect(trashedIds).toEqual([doc.id]);
    expect(await workspace.listFolders()).toEqual([]);
    expect(await workspace.listDocuments()).toEqual([]);
    expect(await (await assets.get(fileId)).text()).toBe('proof-pdf');

    const restored = await history.restoreFolder(parent.id);
    expect(restored.folders.map((f) => f.name)).toEqual(['Math', 'Proofs']);
    expect(restored.documents).toMatchObject([{ id: doc.id, folderId: child.id }]);

    // Trash again, then delete permanently: file must be removed now.
    await history.trashFolder(parent.id);
    await history.purgeDeletedFolder(parent.id);
    expect(await history.listDeleted()).toEqual({ folders: [], documents: [] });
    await expect(assets.get(fileId)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('expires deleted documents and their files after 30 days', async () => {
    const { workspace, assets, history } = repositories;
    const fileId = await storeFile('old-pdf');
    const doc = await workspace.createDocument(
      draft({ kind: 'pdf', title: 'Old', assetId: fileId, pageCount: 1 }),
    );
    await history.saveVersion({ documentId: doc.id, reason: 'open', scene: contentWith([]).scene });
    await history.trashDocument(doc.id);

    // 29 days later: still there.
    nowMs += 29 * DAY_MS;
    await history.purgeExpired();
    expect((await history.listDeleted()).documents).toHaveLength(1);
    expect(await (await assets.get(fileId)).text()).toBe('old-pdf');

    // Past 30 days: gone along with its file and versions.
    nowMs += 2 * DAY_MS;
    await history.purgeExpired();
    expect(await history.listDeleted()).toEqual({ folders: [], documents: [] });
    expect(await history.listVersions(doc.id)).toEqual([]);
    await expect(assets.get(fileId)).rejects.toMatchObject({ code: 'not-found' });
  });
});
