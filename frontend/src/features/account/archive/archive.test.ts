import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import { getRepositories, type DocumentContent } from '@/services/persistence';
import { LIBRARY_PATH, PathNames } from './format';
import { readArchive } from './readArchive';
import { writeArchive } from './writeArchive';

const BASE = { author: 'user' as const, createdAt: 0, x: 0, y: 0, width: 100, height: 50 };
const PICTURE = strToU8('not really a picture');
const quietly = () => {};

const repositories = getRepositories();
const { workspace, assets } = repositories;

function contentWith(assetId: string, secondAssetId = assetId): DocumentContent {
  const scene: SceneData = {
    ...createEmptyScene('grid'),
    elements: {
      image: { ...BASE, id: 'image', type: 'image', assetId },
      second: { ...BASE, id: 'second', type: 'image', assetId: secondAssetId },
      text: { ...BASE, id: 'text', type: 'text', text: 'x < 1', fontSize: 20, color: 'ink.blue' },
    },
    order: ['image', 'second', 'text'],
  };
  const createdAt = '2026-12-23T00:00:00Z';
  const thread = [{ id: 'm1', role: 'user' as const, text: 'Why <b>?', createdAt }];
  return { scene, camera: { x: 1, y: 2, zoom: 3 }, thread };
}

async function unpack(file: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await file.arrayBuffer()));
}

function pack(library: object): Blob {
  const zip = zipSync({ [LIBRARY_PATH]: strToU8(JSON.stringify(library)) });
  return new Blob([new Uint8Array(zip)]);
}

beforeEach(async () => {
  for (const { id } of await workspace.listDocuments()) await workspace.deleteDocument(id);
  for (const { id } of await workspace.listFolders()) await workspace.deleteFolder(id);

  const folder = await workspace.createFolder({ name: 'Algebra: 1/2', parentId: null });
  const file = new Blob([PICTURE], { type: 'image/png' });
  const assetId = await assets.put(file, { contentType: 'image/png' });
  await workspace.createDocument({
    kind: 'draft',
    title: 'Sets',
    folderId: folder.id,
    content: contentWith(assetId),
  });
});

describe('writeArchive', () => {
  it('has a readable page per document, the files and the account', async () => {
    const { file, incomplete } = await writeArchive(repositories, { email: 'a@b.co' }, quietly);
    const entries = await unpack(file);
    const read = (path: string) => strFromU8(entries[path] ?? new Uint8Array());

    expect(incomplete).toEqual([]);
    const page = read('documents/Algebra 1 2/Sets.html');
    expect(page).toContain('x &lt; 1');
    expect(page).toContain('Why &lt;b&gt;?');
    expect(page).toContain('href="../../files/Sets.png"');
    expect(read('files/Sets.png')).toBe(strFromU8(PICTURE));
    expect(read('account.json')).toContain('a@b.co');
  });

  it('names the documents that it could not include, and keeps the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone'),
    });
    const { file, incomplete } = await writeArchive(repositories, null, quietly);
    expect(incomplete).toEqual(['Broken']);
    expect(Object.keys(await unpack(file))).toContain('documents/Algebra 1 2/Sets.html');
  });

  it('keeps everything else of a document that lacks a file', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const there = await assets.put(new Blob([PICTURE]), { contentType: 'image/png' });
    await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone', there),
    });
    const entries = await unpack((await writeArchive(repositories, null, quietly)).file);
    expect(strFromU8(entries['documents/Broken.html'] ?? new Uint8Array())).toContain('x &lt; 1');
    expect(Object.keys(entries)).toContain('files/Broken.png');
  });
});

describe('readArchive', () => {
  it('opens a download again, next to the originals and with ids of its own', async () => {
    const [original] = await workspace.listDocuments();
    const { file } = await writeArchive(repositories, null, quietly);
    const result = await readArchive(file, repositories, 'Opened', quietly);
    expect(result).toEqual({ opened: 1, failed: [], incomplete: [] });

    const copy = (await workspace.listDocuments()).find(({ id }) => id !== original?.id);
    if (!original || !copy) throw new Error('A document is missing.');
    const folders = await workspace.listFolders();
    const parent = folders.find(({ id }) => id === copy.folderId);
    expect(parent?.name).toBe('Algebra: 1/2');
    expect(folders.find(({ id }) => id === parent?.parentId)?.name).toBe('Opened');

    const before = await workspace.loadContent(original.id);
    const after = await workspace.loadContent(copy.id);
    expect(after.thread).toEqual(before.thread);
    expect(after.camera).toEqual(before.camera);
    expect(after.scene.elements.text).toEqual(before.scene.elements.text);

    // The picture is a copy as well, so deleting the original does not take it away.
    await workspace.deleteDocument(original.id);
    const image = after.scene.elements.image;
    if (image?.type !== 'image') throw new Error('The picture is missing.');
    expect(await (await assets.get(image.assetId)).text()).toBe(strFromU8(PICTURE));
  });

  it('opens a document although one of its files is missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const there = await assets.put(new Blob([PICTURE]), { contentType: 'image/png' });
    const original = await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone', there),
    });
    const { file } = await writeArchive(repositories, null, quietly);
    const result = await readArchive(file, repositories, 'Opened', quietly);
    expect(result).toEqual({ opened: 2, failed: [], incomplete: ['Broken'] });

    const copy = (await workspace.listDocuments()).find(
      ({ id, title }) => title === 'Broken' && id !== original.id,
    );
    const { elements } = (await workspace.loadContent(copy?.id ?? '')).scene;
    expect(elements.text).toMatchObject({ text: 'x < 1' });
    const { second } = elements;
    if (second?.type !== 'image') throw new Error('The picture is missing.');
    expect(await (await assets.get(second.assetId)).text()).toBe(strFromU8(PICTURE));
  });

  it.each([
    ['another file', new Blob(['no zip']), 'not a download from InnKI'],
    ['a future format', pack({ version: 2 }), 'newer version'],
    [
      'documents without content',
      pack({ version: 1, documents: [{ id: 'gone', title: 'Gone' }] }),
      'None of the documents',
    ],
  ])('refuses %s and leaves nothing behind', async (_, file, message) => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const folders = await workspace.listFolders();
    const reading = readArchive(file, repositories, 'Opened', quietly);
    await expect(reading).rejects.toThrow(message);
    expect(await workspace.listFolders()).toEqual(folders);
  });
});

it('turns titles into names that every system accepts', () => {
  const names = new PathNames();
  expect(names.reserve('d/', 'a/b: c?', '.html')).toBe('d/a b c.html');
  expect(names.reserve('d/', 'Notes', '.html')).toBe('d/Notes.html');
  expect(names.reserve('d/', 'notes', '.html')).toBe('d/notes (2).html');
  expect(names.reserve('d/', '../..')).toBe('d/Untitled');
});
