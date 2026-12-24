import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalRepositories } from './createLocalRepositories';
import { contentWith, createTestRepositories, imageElement, textElement } from '../testFixtures';
import type { CreateDocumentInput } from '../types';

let repositories: LocalRepositories;
let databaseName: string;

beforeEach(() => {
  databaseName = crypto.randomUUID();
  repositories = createTestRepositories(databaseName);
});

function draft(overrides: Partial<CreateDocumentInput> = {}): CreateDocumentInput {
  return { kind: 'draft', title: 'Draft', folderId: null, content: contentWith([]), ...overrides };
}

function storePdf(text = '%PDF'): Promise<string> {
  return repositories.assets.put(new Blob([text]), { contentType: 'application/pdf' });
}

describe('documents', () => {
  it('survive a reload of the page', async () => {
    const { workspace } = repositories;
    const content = contentWith([textElement('a', 'S = {1, 2}')]);
    const created = await workspace.createDocument(draft({ title: 'Sets', content }));

    const reopened = createTestRepositories(databaseName).workspace;

    expect(await reopened.listDocuments()).toEqual([created]);
    expect(await reopened.loadContent(created.id)).toEqual(content);
  });

  it('keep a client-generated id', async () => {
    const id = crypto.randomUUID();
    expect((await repositories.workspace.createDocument(draft({ id }))).id).toBe(id);
  });

  it('can be renamed and moved without touching the content', async () => {
    const { workspace } = repositories;
    const folder = await workspace.createFolder({ name: 'Algebra', parentId: null });
    const content = contentWith([textElement('a')]);
    const { id } = await workspace.createDocument(draft({ content }));

    await workspace.updateDocumentMeta(id, { title: 'Renamed', folderId: folder.id });

    expect(await workspace.listDocuments()).toMatchObject([
      { id, title: 'Renamed', folderId: folder.id },
    ]);
    expect(await workspace.loadContent(id)).toEqual(content);
  });

  it('merge edits made in two tabs', async () => {
    const { workspace } = repositories;
    const otherTab = createTestRepositories(databaseName).workspace;
    const { id } = await workspace.createDocument(draft());
    await otherTab.loadContent(id);

    await workspace.saveContent(id, contentWith([textElement('here')]));
    await otherTab.saveContent(id, contentWith([textElement('there')]));

    const { scene } = await createTestRepositories(databaseName).workspace.loadContent(id);
    expect(Object.keys(scene.elements).sort()).toEqual(['here', 'there']);
  });

  it('report a missing document as not-found', async () => {
    const { workspace } = repositories;
    await expect(workspace.loadContent('missing')).rejects.toMatchObject({ code: 'not-found' });
    await expect(workspace.saveContent('missing', contentWith([]))).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(workspace.updateDocumentMeta('missing', {})).rejects.toMatchObject({
      code: 'not-found',
    });
  });
});

describe('deleting a document', () => {
  it('deletes its PDF', async () => {
    const { workspace, assets } = repositories;
    const assetId = await storePdf();
    const { id } = await workspace.createDocument(draft({ kind: 'pdf', assetId, pageCount: 1 }));

    await workspace.deleteDocument(id);

    expect(await workspace.listDocuments()).toEqual([]);
    await expect(assets.get(assetId)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('keeps an image that was copied into another document', async () => {
    const { workspace, assets } = repositories;
    const [shared, own] = [await storePdf('shared'), await storePdf('own')];
    const original = await workspace.createDocument(draft());
    await workspace.saveContent(
      original.id,
      contentWith([imageElement('i', shared), imageElement('j', own)]),
    );
    await workspace.createDocument(draft({ content: contentWith([imageElement('k', shared)]) }));

    await workspace.deleteDocument(original.id);

    expect(await (await assets.get(shared)).text()).toBe('shared');
    await expect(assets.get(own)).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('documents that may be offered to an account', () => {
  const titlesFor = async (accountId?: string) =>
    (await repositories.workspace.listDocumentsFor(accountId)).map(({ title }) => title).sort();

  it('leave out the unsaved work of everyone else', async () => {
    const { workspace } = repositories;
    await workspace.createDocument(draft({ title: 'Guest' }));
    await workspace.createDocument(draft({ title: 'Of Ada', accountId: 'ada' }));

    expect(await titlesFor('ada')).toEqual(['Guest', 'Of Ada']);
    expect(await titlesFor('bob')).toEqual(['Guest']);
    expect(await titlesFor()).toEqual(['Guest']);
    // It is still there for whoever uses the browser without an account, as the user was told.
    expect(await workspace.listDocuments()).toHaveLength(2);
  });

  it('leave out copies from before they said whose they are', async () => {
    await repositories.workspace.createDocument(draft({ title: 'Homework (unsaved copy)' }));
    expect(await titlesFor('ada')).toEqual([]);
  });

  it('do not say whose they are when they are listed', async () => {
    const created = await repositories.workspace.createDocument(draft({ accountId: 'ada' }));
    expect(created).not.toHaveProperty('accountId');
  });
});

describe('folders', () => {
  it('are deleted with their subfolders, documents and files', async () => {
    const { workspace, assets } = repositories;
    const parent = await workspace.createFolder({ name: 'Parent', parentId: null });
    const child = await workspace.createFolder({ name: 'Child', parentId: parent.id });
    const other = await workspace.createFolder({ name: 'Other', parentId: null });
    const assetId = await storePdf();
    await workspace.createDocument(draft({ kind: 'pdf', folderId: child.id, assetId }));
    const kept = await workspace.createDocument(draft({ folderId: other.id }));

    await workspace.deleteFolder(parent.id);

    expect(await workspace.listFolders()).toEqual([other]);
    expect(await workspace.listDocuments()).toEqual([kept]);
    await expect(assets.get(assetId)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('cannot be moved into their own subfolder', async () => {
    const { workspace } = repositories;
    const parent = await workspace.createFolder({ name: 'Parent', parentId: null });
    const child = await workspace.createFolder({ name: 'Child', parentId: parent.id });

    await expect(workspace.updateFolder(parent.id, { parentId: child.id })).rejects.toMatchObject({
      code: 'invalid-move',
    });
    await workspace.updateFolder(child.id, { name: 'Top level', parentId: null });

    expect(await workspace.listFolders()).toContainEqual(
      expect.objectContaining({ id: child.id, name: 'Top level', parentId: null }),
    );
  });

  it('must exist before something is put into them', async () => {
    const { workspace } = repositories;
    await expect(workspace.createDocument(draft({ folderId: 'missing' }))).rejects.toMatchObject({
      code: 'not-found',
    });
    expect(await workspace.listDocuments()).toEqual([]);
  });
});

describe('LocalAssetStore', () => {
  it('returns the stored bytes and content type', async () => {
    const blob = await repositories.assets.get(await storePdf('%PDF-1.7'));
    expect(blob.type).toBe('application/pdf');
    expect(await blob.text()).toBe('%PDF-1.7');
  });
});
