import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentContent, Repositories } from '@/services/persistence';
import { createTestRepositories } from '@/services/persistence/testFixtures';
import { readArchive, type OpenedArchive } from './readArchive';
import { archiveOf, contentOf, element, image, PDF, PNG, text, zipOf } from './testFixtures';
import { writeArchive } from './writeArchive';

// There is no canvas in the tests.
vi.mock('./renderPictures', () => ({ renderDocumentPictures: async () => [] }));

let repositories: Repositories;

beforeEach(() => {
  repositories = createTestRepositories();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function storePicture(bytes: Uint8Array<ArrayBuffer> = PNG, type = 'image/png') {
  return repositories.assets.put(new Blob([bytes], { type }), { contentType: type });
}

async function createDocument(title: string, folderId: string | null, content: DocumentContent) {
  return repositories.workspace.createDocument({ kind: 'draft', title, folderId, content });
}

async function download(): Promise<Blob> {
  return (await writeArchive(repositories, { kind: 'backup', account: null })).file;
}

/** The content of the first document in it. */
async function loadOpened({ documents: [document] }: OpenedArchive): Promise<DocumentContent> {
  return repositories.workspace.loadContent(document?.id ?? '');
}

async function bytesOf(assetId: string): Promise<Uint8Array> {
  return new Uint8Array(await (await repositories.assets.get(assetId)).arrayBuffer());
}

function assetIdOf(content: DocumentContent, elementId: string): string {
  const found = content.scene.elements[elementId];
  if (found?.type !== 'image') throw new Error('The picture is missing.');
  return found.assetId;
}

describe('readArchive', () => {
  it('opens a download as a copy in a new folder', async () => {
    const { workspace } = repositories;
    const folder = await workspace.createFolder({ name: 'Algebra: 1/2', parentId: null });
    const original = await createDocument('Sets', folder.id, {
      ...contentOf(image('image', await storePicture()), text('text', 'x < 1')),
      camera: { x: 1, y: 2, zoom: 3 },
      thread: [{ id: 'm', role: 'user', text: 'Why?', createdAt: '2026-12-23T00:00:00Z' }],
      saves: [{ page: 'p', count: 1 }],
    });
    const before = await workspace.loadContent(original.id);
    const opened = await readArchive(await download(), repositories, { wrapInFolder: 'Opened' });
    expect(opened).toMatchObject({ failed: [], incomplete: [] });
    expect(opened.folders).toMatchObject([{ name: 'Algebra: 1/2' }]);
    expect(opened.documents).toMatchObject([{ title: 'Sets', folderId: opened.folders[0]?.id }]);
    const wrapper = (await workspace.listFolders()).find(({ name }) => name === 'Opened');
    expect(opened.folders[0]?.parentId).toBe(wrapper?.id);

    // The picture is a copy as well, so it stays when the original is deleted.
    await workspace.deleteDocument(original.id);
    const after = await loadOpened(opened);
    expect(await bytesOf(assetIdOf(after, 'image'))).toEqual(PNG);
    expect(after.scene.elements.text).toEqual(before.scene.elements.text);
    expect(after).toMatchObject({ camera: before.camera, thread: before.thread });
    expect(after.saves).toBeUndefined();
  });

  it('numbers what has the name of something in the same folder', async () => {
    const { workspace } = repositories;
    const inbox = await workspace.createFolder({ name: 'Inbox', parentId: null });
    const file = archiveOf(
      {
        folders: [{ id: 'f', parentId: null, name: 'Algebra' }],
        documents: [
          { id: 'a', folderId: null, title: 'Sets' },
          { id: 'b', folderId: 'f', title: 'Sets' },
        ],
      },
      { a: contentOf(), b: contentOf() },
    );
    const titles = async () => {
      const opened = await readArchive(file, repositories, { parentFolderId: inbox.id });
      return [...opened.folders.map(({ name }) => name), ...opened.documents.map((d) => d.title)];
    };
    expect(await titles()).toEqual(['Algebra', 'Sets', 'Sets']);
    expect(await titles()).toEqual(['Algebra 2', 'Sets 2', 'Sets']);
    expect(await workspace.listDocuments()).toHaveLength(4);
  });

  it('opens a download from version 1.0', async () => {
    const library = {
      format: 'innki',
      version: 1,
      folders: [],
      documents: [{ id: 'old', folderId: null, kind: 'draft', title: 'From 1.0' }],
      files: [],
    };
    const thread = [{ id: 'm', role: 'assistant', text: 'Hello', createdAt: '2026-01-01T00:00Z' }];
    const content = {
      ...contentOf(text('t', 'Old note')),
      camera: { x: 1, y: 2, zoom: 1 },
      thread,
    };
    const opened = await readArchive(archiveOf(library, { old: content }), repositories);
    expect(opened.documents).toMatchObject([{ title: 'From 1.0' }]);
    expect(await loadOpened(opened)).toEqual(content);
  });

  it('opens a document without a missing file, whose id it does not keep', async () => {
    const picture = await storePicture();
    await createDocument('Broken', null, contentOf(image('a', 'gone'), image('b', picture)));
    const opened = await readArchive(await download(), repositories);
    expect(opened).toMatchObject({ failed: [], incomplete: ['Broken'] });
    const content = await loadOpened(opened);
    expect(assetIdOf(content, 'a')).not.toBe('gone');
    expect(await bytesOf(assetIdOf(content, 'b'))).toEqual(PNG);
  });

  it('opens the writing of a document although one of its pictures is refused', async () => {
    const bitmap = await storePicture(new Uint8Array([0x42, 0x4d]), 'image/bmp');
    await createDocument('Scan', null, contentOf(image('a', bitmap), text('t', 'My notes')));
    const opened = await readArchive(await download(), repositories);
    expect(opened).toMatchObject({ failed: [], incomplete: ['Scan'] });
    expect(opened.documents).toHaveLength(1);
  });

  it('opens a PDF with an attachment that looks like the next file of the archive', async () => {
    const attachment = new Uint8Array(await zipOf({ 'inner.txt': 'inner' }).arrayBuffer());
    const pdf = new Uint8Array([...PDF, ...attachment, ...PDF]);
    await repositories.workspace.createDocument({
      kind: 'pdf',
      title: 'Sheet',
      folderId: null,
      assetId: await storePicture(pdf, 'application/pdf'),
      content: contentOf(),
    });
    const opened = await readArchive(await download(), repositories);
    expect(opened).toMatchObject({ failed: [], incomplete: [] });
    expect(await bytesOf(opened.documents[0]?.assetId ?? '')).toEqual(pdf);
  });

  it('opens a download of hundreds of documents with large files', async () => {
    const ids = Array.from({ length: 600 }, (_, index) => `d${index}`);
    const documents = ids.map((id) => ({ id, title: 'Notes' }));
    const contents = Object.fromEntries(ids.map((id) => [id, contentOf(image('i', 'none'))]));
    const copies = ids.flatMap((id) =>
      ['html', 'md', 'png'].map((type) => [`documents/${id}.${type}`, PNG]),
    );
    const file = archiveOf({ documents }, contents, {
      'files/lectures.pdf': new Uint8Array(101 * 1024 * 1024),
      ...Object.fromEntries(copies),
    });
    const opened = await readArchive(file, repositories);
    expect(opened.documents).toHaveLength(600);
  });

  it('keeps no file of a document that could not be stored', async () => {
    const { workspace, assets } = repositories;
    const stored: string[] = [];
    const put = assets.put.bind(assets);
    vi.spyOn(assets, 'put').mockImplementation(async (file, options) => {
      const id = await put(file, options);
      stored.push(id);
      return id;
    });
    const file = archiveOf(
      {
        documents: [
          { id: 'a', title: 'A' },
          { id: 'b', title: 'B' },
        ],
        files: [{ id: 'p', path: 'files/p.png', contentType: 'image/png' }],
      },
      { a: contentOf(image('i', 'p')), b: contentOf(image('i', 'p')) },
      { 'files/p.png': PNG },
    );
    vi.spyOn(workspace, 'createDocument').mockRejectedValueOnce(new Error('offline'));
    const opened = await readArchive(file, repositories);
    expect(opened).toMatchObject({ failed: ['A'], incomplete: [] });
    const [first = '', second = ''] = stored;
    await expect(assets.get(first)).rejects.toThrow();
    expect(assetIdOf(await loadOpened(opened), 'i')).toBe(second);
  });

  it.each([
    ['another file', new Blob(['no zip']), 'not a valid InnKI file'],
    ['another ZIP', zipOf({ 'a.txt': 'a' }), 'not a download or shared file from InnKI'],
    ['a future format', archiveOf({ version: 2 }), 'newer version'],
    ['another format', archiveOf({ format: 'other' }), 'not a valid InnKI file'],
    ['an empty archive', archiveOf({}), 'no documents'],
    [
      'documents without content',
      archiveOf({ documents: [{ id: 'gone', title: 'Gone' }] }),
      'None of the documents',
    ],
  ])('refuses %s and leaves nothing behind', async (_, file, message) => {
    const reading = readArchive(file, repositories, { wrapInFolder: 'Opened' });
    await expect(reading).rejects.toThrow(message);
    expect(await repositories.workspace.listFolders()).toEqual([]);
  });

  it('removes what it has already created when it is stopped', async () => {
    const documents = [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B', folderId: 'f' },
      { id: 'c', title: 'C' },
    ];
    const folders = [{ id: 'f', name: 'F' }];
    const contents = { a: contentOf(), b: contentOf(), c: contentOf() };
    const reading = readArchive(archiveOf({ folders, documents }, contents), repositories, {
      onProgress: (done) => {
        if (done === 2) throw new Error('stopped');
      },
    });
    await expect(reading).rejects.toThrow('stopped');
    expect(await repositories.workspace.listFolders()).toEqual([]);
    expect(await repositories.workspace.listDocuments()).toEqual([]);
  });
});

it('keeps the pages of a PDF', async () => {
  const page = element('page', 'pdf-page', { assetId: 'p', pageNumber: 1, locked: true });
  const file = archiveOf(
    {
      documents: [{ id: 'd', kind: 'pdf', title: 'Sheet', assetId: 'p', pageCount: 1 }],
      files: [{ id: 'p', path: 'files/p.pdf', contentType: 'application/pdf' }],
    },
    { d: contentOf(page) },
    { 'files/p.pdf': PDF },
  );
  const verifyPdf = vi.fn(async () => {});
  const opened = await readArchive(file, repositories, { verifyPdf });
  const [document] = opened.documents;
  expect(document).toMatchObject({ kind: 'pdf', pageCount: 1 });
  const { scene } = await loadOpened(opened);
  expect(scene.elements.page).toMatchObject({ assetId: document?.assetId, locked: true });
  expect(verifyPdf).toHaveBeenCalledOnce();
});
