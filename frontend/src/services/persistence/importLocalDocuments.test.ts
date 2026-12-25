import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importLocalDocuments } from './importLocalDocuments';
import type { LocalRepositories } from './local/createLocalRepositories';
import { contentWith, createTestRepositories, imageElement, textElement } from './testFixtures';
import type { Repositories } from './types';

let local: LocalRepositories;
/** Stands in for the account: the same contract, on its own database. */
let cloud: Repositories;

beforeEach(() => {
  local = createTestRepositories();
  cloud = { ...createTestRepositories(), mode: 'cloud' };
});

function storeFile(text: string): Promise<string> {
  return local.assets.put(new Blob([text]), { contentType: 'application/pdf' });
}

function createDraft(title: string, elementId = 'a') {
  const content = contentWith([textElement(elementId)]);
  return local.workspace.createDocument({ kind: 'draft', title, folderId: null, content });
}

async function importAll(onProgress?: (done: number, total: number) => void) {
  const ids = (await local.workspace.listDocuments()).map(({ id }) => id);
  return importLocalDocuments(local, cloud, ids, onProgress);
}

async function titles(repositories: Repositories): Promise<string[]> {
  return (await repositories.workspace.listDocuments()).map((document) => document.title).sort();
}

describe('importLocalDocuments', () => {
  it('moves folders, documents and files, and keeps their ids', async () => {
    const parent = await local.workspace.createFolder({ name: 'Uni', parentId: null });
    const child = await local.workspace.createFolder({ name: 'Algebra', parentId: parent.id });
    const [pdf, image] = [await storeFile('pdf'), await storeFile('image')];
    const content = contentWith([imageElement('i', image)]);
    const document = await local.workspace.createDocument({
      kind: 'pdf',
      title: 'Sheet 1',
      folderId: child.id,
      assetId: pdf,
      pageCount: 2,
      content,
    });

    const result = await importAll();

    expect(result).toEqual({ imported: 1, failed: [] });
    expect((await cloud.workspace.listFolders()).map(({ id, name }) => ({ id, name }))).toEqual(
      expect.arrayContaining([
        { id: parent.id, name: 'Uni' },
        { id: child.id, name: 'Algebra' },
      ]),
    );
    expect(await cloud.workspace.listDocuments()).toMatchObject([
      { id: document.id, kind: 'pdf', title: 'Sheet 1', folderId: child.id, assetId: pdf },
    ]);
    expect(await cloud.workspace.loadContent(document.id)).toEqual(content);
    expect(await (await cloud.assets.get(pdf)).text()).toBe('pdf');
    expect(await (await cloud.assets.get(image)).text()).toBe('image');

    expect(await local.workspace.listDocuments()).toEqual([]);
    expect(await local.workspace.listFolders()).toEqual([]);
    await expect(local.assets.get(pdf)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('keeps a document that did not arrive, and imports it on the next try', async () => {
    const folder = await local.workspace.createFolder({ name: 'Uni', parentId: null });
    const assetId = await storeFile('pdf');
    await createDraft('Arrives');
    await local.workspace.createDocument({
      kind: 'pdf',
      title: 'Fails',
      folderId: folder.id,
      assetId,
      content: contentWith([]),
    });
    vi.spyOn(cloud.assets, 'put').mockRejectedValueOnce(new Error('offline'));

    const first = await importAll();

    expect(first).toMatchObject({ imported: 1, failed: [{ title: 'Fails' }] });
    expect(await titles(local)).toEqual(['Fails']);
    expect(await local.workspace.listFolders()).toHaveLength(1);
    expect(await (await local.assets.get(assetId)).text()).toBe('pdf');

    expect(await importAll()).toEqual({ imported: 1, failed: [] });
    expect(await titles(cloud)).toEqual(['Arrives', 'Fails']);
    expect(await local.workspace.listFolders()).toEqual([]);
  });

  it('does not duplicate a document that arrived before the import was interrupted', async () => {
    const { id } = await createDraft('Interrupted');
    vi.spyOn(local.workspace, 'deleteDocumentIfUnchanged').mockRejectedValueOnce(
      new Error('tab closed'),
    );
    await importAll();
    expect(await titles(local)).toEqual(['Interrupted']);

    await importAll();

    expect(await cloud.workspace.listDocuments()).toMatchObject([{ id }]);
    expect(await titles(local)).toEqual([]);
  });

  it('keeps both versions when an already imported document was edited', async () => {
    const { id } = await createDraft('Sets');
    vi.spyOn(local.workspace, 'deleteDocumentIfUnchanged').mockRejectedValueOnce(
      new Error('tab closed'),
    );
    await importAll();
    const cloudEdit = contentWith([textElement('edited in the account')]);
    await cloud.workspace.saveContent(id, cloudEdit);

    await importAll();

    expect(await titles(cloud)).toEqual(['Sets', 'Sets (from this device)']);
    expect(await cloud.workspace.loadContent(id)).toEqual(cloudEdit);
    expect(await titles(local)).toEqual([]);
  });

  it('does not delete a document that is edited while it is being uploaded', async () => {
    const { id } = await createDraft('Busy');
    const createDocument = cloud.workspace.createDocument.bind(cloud.workspace);
    vi.spyOn(cloud.workspace, 'createDocument').mockImplementationOnce(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 5)); // a later updatedAt
      await local.workspace.saveContent(id, contentWith([textElement('late edit')]));
      return createDocument(input);
    });

    const result = await importAll();

    expect(result.failed).toHaveLength(1);
    expect((await local.workspace.loadContent(id)).scene.order).toEqual(['late edit']);
  });

  it('moves a document without a file that is gone, instead of holding up the rest', async () => {
    const image = await storeFile('image');
    const content = contentWith([
      textElement('written'),
      imageElement('gone', 'gone'),
      imageElement('there', image),
    ]);
    await local.workspace.createDocument({
      kind: 'draft',
      title: 'Notes',
      folderId: null,
      content,
    });

    expect(await importAll()).toEqual({ imported: 1, failed: [] });

    const [document] = await cloud.workspace.listDocuments();
    expect(await cloud.workspace.loadContent(document?.id ?? '')).toEqual(content);
    expect(await (await cloud.assets.get(image)).text()).toBe('image');
  });

  it('takes the study sessions along, once', async () => {
    await createDraft('Sets');
    const session = {
      id: 'session',
      notebookId: 'math',
      title: 'Sets',
      plan: 'pomodoro' as const,
      startsAt: '2026-12-23T09:00:00.000Z',
      plannedMinutes: 60,
      goals: [{ text: 'Sheet 3', isReached: true, note: 'Easy' }],
      studiedSeconds: 3000,
      reviewedAt: null,
    };
    await local.study.addSession(session);
    // It arrived before, but the import was interrupted.
    await cloud.study.addSession(session);
    await importAll();
    expect(await cloud.study.listSessions()).toEqual([session]);
    expect(await local.study.listSessions()).toEqual([]);
  });

  it('reports progress', async () => {
    await createDraft('One');
    await createDraft('Two');
    const onProgress = vi.fn();

    await importAll(onProgress);

    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
  });

  it('leaves documents alone that were not asked for', async () => {
    const wanted = await createDraft('Sets');
    await createDraft('Private');
    await importLocalDocuments(local, cloud, [wanted.id]);
    expect(await titles(cloud)).toEqual(['Sets']);
    expect(await titles(local)).toEqual(['Private']);
  });
});
