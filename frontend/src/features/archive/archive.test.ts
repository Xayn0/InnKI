import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import {
  getRepositories,
  type DocumentContent,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';
import { createTestRepositories } from '@/services/persistence/testFixtures';
import { APP_VERSION, isArchiveFile, LIBRARY_PATH, PathNames, safeFileName } from './format';
import { readArchive } from './readArchive';
import { writeArchive } from './writeArchive';

const BASE = { author: 'user' as const, createdAt: 0, x: 0, y: 0, width: 100, height: 50 };
/** Valid PNG header + minimal IEND bytes so magic-byte validation accepts it. */
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
]);
const FAKE_AI_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xaa, 0xbb]);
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
      aiBlock: {
        ...BASE,
        id: 'aiBlock',
        author: 'ai',
        y: 80,
        type: 'block',
        data: { kind: 'markdown', title: 'Answer', markdown: '$x = 0$' },
      },
    },
    order: ['image', 'second', 'text', 'aiBlock'],
  };
  const createdAt = '2026-12-23T00:00:00Z';
  const thread = [{ id: 'm1', role: 'user' as const, text: 'Why <b>?', createdAt }];
  return {
    scene,
    camera: { x: 1, y: 2, zoom: 3 },
    thread,
    saves: [{ page: 'secret-page-id-999', count: 4 }],
  };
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
  const file = new Blob([PNG_BYTES], { type: 'image/png' });
  const assetId = await assets.put(file, { contentType: 'image/png' });
  await workspace.createDocument({
    kind: 'draft',
    title: 'Sets',
    folderId: folder.id,
    content: contentWith(assetId),
  });
});

describe('writeArchive (backup)', () => {
  it('writes HTML, Markdown, pictures, files, version info and account, without save marks', async () => {
    const { file, incomplete } = await writeArchive(
      repositories,
      { kind: 'backup', account: { email: 'a@b.co' } },
      {
        exportedAt: '2026-12-23T12:00:00.000Z',
        renderPictures: async (_scene, parts) =>
          parts.map(({ bounds, hasAi }) => ({
            bounds,
            normal: PNG_BYTES,
            ai: hasAi ? FAKE_AI_PNG : undefined,
          })),
      },
    );
    const entries = await unpack(file);
    const read = (path: string) => strFromU8(entries[path] ?? new Uint8Array());

    expect(incomplete).toEqual([]);
    const page = read('documents/Algebra 1 2/Sets.html');
    expect(page).toContain('x &lt; 1');
    expect(page).toContain('Why &lt;b&gt;?');
    expect(page).toContain('href="../../files/Sets.png"');
    expect(page).toContain(`InnKI ${APP_VERSION}`);

    const md = read('documents/Algebra 1 2/Sets.md');
    expect(md).toContain('# Sets');
    expect(md).toContain('x < 1');
    expect(md).toContain('$x = 0$');
    expect(md).toContain('Camera: x: 1, y: 2, zoom: 3');
    expect(md).toContain(`InnKI ${APP_VERSION}`);
    expect(md).toContain('Sets.png');
    expect(md).toContain('Sets%20-%20ai.png');

    expect(entries['documents/Algebra 1 2/Sets.png']).toEqual(PNG_BYTES);
    expect(entries['documents/Algebra 1 2/Sets - ai.png']).toEqual(FAKE_AI_PNG);
    expect(entries['files/Sets.png']).toEqual(PNG_BYTES);
    expect(read('account.json')).toContain('a@b.co');
    expect(read('README.txt')).toContain(`InnKI ${APP_VERSION}`);
    expect(read('README.txt')).toContain('2026-12-23');

    // Save marks are internal sync state and must not appear in exported document content.
    const allText = Object.entries(entries)
      .filter(([path]) => path.endsWith('.json'))
      .map(([, bytes]) => strFromU8(bytes))
      .join('\n');
    expect(allText).not.toContain('secret-page-id-999');
  });

  it('names the documents that it could not include, and keeps the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone'),
    });
    const { file, incomplete } = await writeArchive(repositories, {
      kind: 'backup',
      account: null,
    });
    expect(incomplete).toEqual(['Broken']);
    expect(Object.keys(await unpack(file))).toContain('documents/Algebra 1 2/Sets.html');
  });

  it('keeps everything else of a document that lacks a file', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const there = await assets.put(new Blob([PNG_BYTES]), { contentType: 'image/png' });
    await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone', there),
    });
    const { file } = await writeArchive(repositories, { kind: 'backup', account: null });
    const entries = await unpack(file);
    expect(strFromU8(entries['documents/Broken.html'] ?? new Uint8Array())).toContain('x &lt; 1');
    expect(Object.keys(entries)).toContain('files/Broken.png');
  });
});

describe('writeArchive (share .innki) privacy and selection', () => {
  it('excludes account data, save marks, account ids, asset paths and unselected titles', async () => {
    const privateOuter: FolderRecord = {
      id: 'folder-private-outer',
      parentId: null,
      name: 'Medical Records Private',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const sharedFolder: FolderRecord = {
      id: 'folder-shared-orig-id',
      parentId: privateOuter.id,
      name: 'Linear algebra',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const secretDoc: DocumentMeta = {
      id: 'doc-secret-other',
      folderId: privateOuter.id,
      kind: 'draft',
      title: 'Secret Diary Title',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    // Simulate stray internal fields (accountId on unsaved copies, ownerId, path-like assetId).
    const sharedDoc = {
      id: 'doc-shared-orig-id',
      folderId: sharedFolder.id,
      kind: 'draft' as const,
      title: 'Eigenvalues',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      accountId: 'user-uuid-ada-secret',
      ownerId: 'owner-uuid-secret',
    };
    const leakedAssetId = 'user-uuid-ada-secret/private-asset-path';
    const docContent = contentWith(leakedAssetId);

    const fakeRepos: Repositories = {
      mode: 'cloud',
      accountId: 'user-uuid-ada-secret',
      workspace: {
        listFolders: async () => [
          { ...privateOuter, ownerId: 'owner-uuid-secret' } as FolderRecord,
          { ...sharedFolder, ownerId: 'owner-uuid-secret' } as FolderRecord,
        ],
        listDocuments: async () => [secretDoc, sharedDoc],
        loadContent: async (id) => {
          if (id === sharedDoc.id) return docContent;
          throw new Error('Must not load unselected document');
        },
        createFolder: async () => {
          throw new Error('unused');
        },
        updateFolder: async () => {},
        deleteFolder: async () => {},
        createDocument: async () => {
          throw new Error('unused');
        },
        updateDocumentMeta: async () => {},
        saveContent: async () => {},
        deleteDocument: async () => {},
      },
      assets: {
        get: async () => new Blob([PNG_BYTES], { type: 'image/png' }),
        put: async () => '',
        delete: async () => {},
      },
      history: repositories.history,
    };

    const { file } = await writeArchive(fakeRepos, {
      kind: 'share',
      selection: { documentIds: [sharedDoc.id] },
    });
    const entries = await unpack(file);
    const paths = Object.keys(entries);
    expect(paths).not.toContain('account.json');
    expect(paths).toContain('documents/Eigenvalues.html');
    expect(paths).toContain('documents/Eigenvalues.md');

    const dump = paths
      .map(
        (path) =>
          `${path}\n${path.endsWith('.png') ? '' : strFromU8(entries[path] ?? new Uint8Array())}`,
      )
      .join('\n');

    expect(dump).not.toContain('Medical Records Private');
    expect(dump).not.toContain('Secret Diary Title');
    expect(dump).not.toContain('Linear algebra');
    expect(dump).not.toContain('user-uuid-ada-secret');
    expect(dump).not.toContain('owner-uuid-secret');
    expect(dump).not.toContain('private-asset-path');
    expect(dump).not.toContain('secret-page-id-999');
    expect(dump).not.toContain(sharedDoc.id);
    expect(dump).not.toContain(sharedFolder.id);
    expect(dump).toContain('Eigenvalues');
    expect(dump).toContain('x < 1');
  });

  it('shares a folder with its subfolders at archive root without leaking its parent', async () => {
    const outer = await workspace.createFolder({ name: 'Private Parent', parentId: null });
    const inner = await workspace.createFolder({ name: 'Linear algebra', parentId: outer.id });
    const sub = await workspace.createFolder({ name: 'Proofs', parentId: inner.id });
    await workspace.createDocument({
      kind: 'draft',
      title: 'Matrices',
      folderId: sub.id,
      content: { scene: createEmptyScene(), camera: null, thread: [] },
    });

    const { file } = await writeArchive(repositories, {
      kind: 'share',
      selection: { folderIds: [inner.id] },
    });
    const entries = await unpack(file);
    const library = JSON.parse(strFromU8(entries[LIBRARY_PATH] ?? new Uint8Array())) as {
      folders: FolderRecord[];
      documents: DocumentMeta[];
    };

    // The browser's database lists folders by their random ids.
    const folders = library.folders.toSorted((a, b) => a.name.localeCompare(b.name));
    expect(folders.map(({ name, parentId }) => ({ name, isRoot: parentId === null }))).toEqual([
      { name: 'Linear algebra', isRoot: true },
      { name: 'Proofs', isRoot: false },
    ]);
    expect(library.documents.map(({ title }) => title)).toEqual(['Matrices']);
    expect(Object.keys(entries)).toContain('documents/Linear algebra/Proofs/Matrices.md');
    expect(strFromU8(entries[LIBRARY_PATH] ?? new Uint8Array())).not.toContain('Private Parent');
  });

  it('excludes earlier versions, recently deleted items, and their assets from backups and shared files', async () => {
    const { history } = repositories;
    const [liveDoc] = await workspace.listDocuments();
    if (!liveDoc) throw new Error('Missing fixture document');

    // Save an earlier version containing secret text and a version-only image.
    const oldAssetId = await assets.put(new Blob([FAKE_AI_PNG]), { contentType: 'image/png' });
    const oldScene: SceneData = {
      ...createEmptyScene('dots'),
      elements: {
        oldText: {
          ...BASE,
          id: 'oldText',
          type: 'text',
          text: 'SECRET_OLD_VERSION_TEXT',
          fontSize: 20,
          color: 'ink.default',
        },
        oldImg: { ...BASE, id: 'oldImg', type: 'image', assetId: oldAssetId },
      },
      order: ['oldText', 'oldImg'],
    };
    await history.saveVersion({
      documentId: liveDoc.id,
      reason: 'open',
      scene: oldScene,
    });

    // Move a folder with a document (and trash-only image) plus a standalone doc to Recently deleted.
    const trashedFolder = await workspace.createFolder({
      name: 'DELETED_FOLDER_SECRET',
      parentId: null,
    });
    const trashAssetId = await assets.put(new Blob([FAKE_AI_PNG]), { contentType: 'image/png' });
    const trashedDoc = await workspace.createDocument({
      kind: 'draft',
      title: 'DELETED_DOC_SECRET',
      folderId: trashedFolder.id,
      content: {
        scene: {
          ...createEmptyScene('dots'),
          elements: {
            t: {
              ...BASE,
              id: 't',
              type: 'text',
              text: 'DELETED_BODY_SECRET',
              fontSize: 20,
              color: 'ink.default',
            },
            img: { ...BASE, id: 'img', type: 'image', assetId: trashAssetId },
          },
          order: ['t', 'img'],
        },
        camera: null,
        thread: [],
      },
    });
    await history.trashFolder(trashedFolder.id);

    const standalone = await workspace.createDocument({
      kind: 'draft',
      title: 'STANDALONE_TRASH_SECRET',
      folderId: null,
      content: { scene: createEmptyScene(), camera: null, thread: [] },
    });
    await history.trashDocument(standalone.id);

    const backup = await writeArchive(repositories, { kind: 'backup', account: null });
    const shared = await writeArchive(repositories, {
      kind: 'share',
      selection: { documentIds: [liveDoc.id] },
    });

    for (const archive of [backup.file, shared.file]) {
      const entries = await unpack(archive);
      const paths = Object.keys(entries);
      const fileEntries = paths.filter((path) => path.startsWith('files/'));
      expect(fileEntries).toHaveLength(1);
      const dump = paths
        .map(
          (path) =>
            `${path}\n${path.endsWith('.png') ? '' : strFromU8(entries[path] ?? new Uint8Array())}`,
        )
        .join('\n');
      expect(dump).toContain('Sets');
      expect(dump).not.toContain('SECRET_OLD_VERSION_TEXT');
      expect(dump).not.toContain('DELETED_FOLDER_SECRET');
      expect(dump).not.toContain('DELETED_DOC_SECRET');
      expect(dump).not.toContain('DELETED_BODY_SECRET');
      expect(dump).not.toContain('STANDALONE_TRASH_SECRET');
      expect(dump).not.toContain(oldAssetId);
      expect(dump).not.toContain(trashAssetId);
      expect(dump).not.toContain(trashedDoc.id);
    }

    // Both retained assets must still exist in storage for history and Recently deleted.
    await expect(assets.get(oldAssetId)).resolves.toBeInstanceOf(Blob);
    await expect(assets.get(trashAssetId)).resolves.toBeInstanceOf(Blob);

    await history.emptyDeleted();
    await history.deleteDocumentVersions(liveDoc.id);
  });
});

describe('readArchive', () => {
  it('opens a backup into a dated wrapper folder with new ids', async () => {
    const [original] = await workspace.listDocuments();
    const { file } = await writeArchive(repositories, { kind: 'backup', account: null });
    const result = await readArchive(file, repositories, { wrapInFolder: 'Opened' });
    expect(result).toMatchObject({ opened: 1, failed: [], incomplete: [] });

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
    expect(after.saves).toBeUndefined();

    // The picture is a copy as well, so deleting the original does not take it away.
    await workspace.deleteDocument(original.id);
    const image = after.scene.elements.image;
    if (image?.type !== 'image') throw new Error('The picture is missing.');
    expect(new Uint8Array(await (await assets.get(image.assetId)).arrayBuffer())).toEqual(
      PNG_BYTES,
    );
  });

  it('opens a shared .innki file directly into the dropped folder without replacing anything', async () => {
    const [original] = await workspace.listDocuments();
    if (!original) throw new Error('Missing fixture document');
    const inbox = await workspace.createFolder({ name: 'Inbox', parentId: null });
    const { file } = await writeArchive(repositories, {
      kind: 'share',
      selection: { documentIds: [original.id] },
    });

    const first = await readArchive(file, repositories, { parentFolderId: inbox.id });
    expect(first.opened).toBe(1);
    expect(first.folders).toEqual([]);
    expect(first.documents[0]).toMatchObject({ title: 'Sets', folderId: inbox.id });

    // Opening the exact same file into the same folder again adds a second copy instead of replacing.
    const second = await readArchive(file, repositories, { parentFolderId: inbox.id });
    expect(second.documents[0]).toMatchObject({ title: 'Sets 2', folderId: inbox.id });
    expect(second.documents[0]?.id).not.toBe(first.documents[0]?.id);
  });

  it('still opens an old v1.0 ZIP download unchanged', async () => {
    const oldLibrary = {
      format: 'innki',
      version: 1,
      folders: [],
      documents: [
        {
          id: 'old-doc-1',
          folderId: null,
          kind: 'draft',
          title: 'From 1.0',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      files: [],
    };
    const oldContent = {
      scene: {
        version: 1,
        paper: 'dots',
        elements: {
          t1: {
            ...BASE,
            id: 't1',
            type: 'text',
            text: 'Legacy note',
            fontSize: 18,
            color: 'ink.default',
          },
        },
        order: ['t1'],
      },
      camera: { x: 10, y: 20, zoom: 1.5 },
      thread: [
        { id: 'm1', role: 'assistant', text: 'Hello from 1.0', createdAt: '2026-01-01T00:00:00Z' },
      ],
    };
    const oldZip = new Blob([
      new Uint8Array(
        zipSync({
          [LIBRARY_PATH]: strToU8(JSON.stringify(oldLibrary)),
          'innki/old-doc-1.json': strToU8(JSON.stringify(oldContent)),
        }),
      ),
    ]);

    const result = await readArchive(oldZip, repositories);
    expect(result.opened).toBe(1);
    expect(result.documents[0]?.title).toBe('From 1.0');
    const loaded = await workspace.loadContent(result.documents[0]!.id);
    expect(loaded.scene.elements.t1).toMatchObject({ text: 'Legacy note' });
    expect(loaded.thread).toHaveLength(1);
  });

  it('opens a document although one of its files is missing, and never keeps an untrusted asset id', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const there = await assets.put(new Blob([PNG_BYTES]), { contentType: 'image/png' });
    const original = await workspace.createDocument({
      kind: 'draft',
      title: 'Broken',
      folderId: null,
      content: contentWith('gone', there),
    });
    const { file } = await writeArchive(repositories, { kind: 'backup', account: null });
    const result = await readArchive(file, repositories, { wrapInFolder: 'Opened' });
    expect(result).toMatchObject({ opened: 2, failed: [], incomplete: ['Broken'] });

    const copy = (await workspace.listDocuments()).find(
      ({ id, title }) => title === 'Broken' && id !== original.id,
    );
    const { elements } = (await workspace.loadContent(copy?.id ?? '')).scene;
    expect(elements.text).toMatchObject({ text: 'x < 1' });
    const { image, second } = elements;
    if (image?.type !== 'image' || second?.type !== 'image') {
      throw new Error('Expected image elements.');
    }
    expect(image.assetId).not.toBe('gone');
    expect(new Uint8Array(await (await assets.get(second.assetId)).arrayBuffer())).toEqual(
      PNG_BYTES,
    );
  });

  it('opens the writing of a document although one of its pictures is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const bitmap = await assets.put(new Blob(['BM']), { contentType: 'image/bmp' });
    await workspace.createDocument({
      kind: 'draft',
      title: 'Scan',
      folderId: null,
      content: contentWith(bitmap),
    });
    const { file } = await writeArchive(repositories, { kind: 'backup', account: null });
    const result = await readArchive(file, repositories, { wrapInFolder: 'Opened' });
    expect(result).toMatchObject({ opened: 2, failed: [], incomplete: ['Scan'] });
  });

  it('opens a download of hundreds of documents with large files', async () => {
    const documents = Array.from({ length: 600 }, (_, index) => ({
      id: `d${index}`,
      title: 'Notes',
    }));
    const entries: Record<string, Uint8Array> = {
      'files/lectures.pdf': new Uint8Array(101 * 1024 * 1024),
      [LIBRARY_PATH]: strToU8(JSON.stringify({ version: 1, documents })),
    };
    for (const { id } of documents) {
      entries[`innki/${id}.json`] = strToU8(JSON.stringify(contentWith('none')));
      for (const type of ['html', 'md', 'png']) entries[`documents/${id}.${type}`] = PNG_BYTES;
    }
    const file = new Blob([new Uint8Array(zipSync(entries, { level: 0 }))]);
    const result = await readArchive(file, createTestRepositories());
    expect(result).toMatchObject({ opened: 600, failed: [] });
  });

  it.each([
    ['another file', new Blob(['no zip']), 'not a valid InnKI file'],
    ['a future format', pack({ version: 2 }), 'newer version'],
    [
      'documents without content',
      pack({ version: 1, documents: [{ id: 'gone', title: 'Gone' }] }),
      'None of the documents',
    ],
  ])('refuses %s and leaves nothing behind', async (_, file, message) => {
    vi.spyOn(console, 'error').mockImplementation(quietly);
    const folders = await workspace.listFolders();
    const reading = readArchive(file, repositories, { wrapInFolder: 'Opened' });
    await expect(reading).rejects.toThrow(message);
    expect(await workspace.listFolders()).toEqual(folders);
  });
});

it('turns titles into safe file names and recognizes archive extensions', () => {
  const names = new PathNames();
  expect(names.reserve('d/', 'a/b: c?', '.html')).toBe('d/a b c.html');
  expect(names.reserve('d/', 'Notes', '.html')).toBe('d/Notes.html');
  expect(names.reserve('d/', 'notes', '.html')).toBe('d/notes (2).html');
  expect(names.reserve('d/', '../..')).toBe('d/Untitled');
  expect(safeFileName('Linear algebra: 1/2?')).toBe('Linear algebra 1 2');
  expect(isArchiveFile({ name: 'Notes.innki', type: '' })).toBe(true);
  expect(isArchiveFile({ name: 'Backup.ZIP', type: '' })).toBe(true);
  expect(isArchiveFile({ name: 'Sheet.pdf', type: 'application/pdf' })).toBe(false);
});
