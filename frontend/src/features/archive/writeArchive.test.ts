import { strFromU8 } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/config/env';
import type { DocumentContent, Repositories } from '@/services/persistence';
import { createTestRepositories } from '@/services/persistence/testFixtures';
import { isArchiveFile, LIBRARY_PATH, PathNames, type ArchivedLibrary } from './format';
import { renderDocumentPictures } from './renderPictures';
import { allText, contentOf, element, image, PNG, text, unpack } from './testFixtures';
import { writeArchive, type WriteArchiveMode } from './writeArchive';

// There is no canvas in the tests.
vi.mock('./renderPictures', () => ({ renderDocumentPictures: vi.fn() }));

const NORMAL_PICTURE = new Uint8Array([1]);
const AI_PICTURE = new Uint8Array([2]);
const BACKUP: WriteArchiveMode = { kind: 'backup', account: null };

let repositories: Repositories;

beforeEach(() => {
  repositories = createTestRepositories();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(renderDocumentPictures).mockImplementation(async (_, parts) =>
    parts.map(({ bounds, hasAi }) => ({
      bounds,
      normal: NORMAL_PICTURE,
      ai: hasAi ? AI_PICTURE : undefined,
    })),
  );
});

/** With everything that a document can have. */
function richContent(...assetIds: string[]): DocumentContent {
  const answer = { kind: 'markdown', title: 'Answer', markdown: '$x = 0$' } as const;
  return {
    ...contentOf(
      ...assetIds.map((assetId, index) => image(`image-${index}`, assetId)),
      text('text', 'x < 1'),
      element('block', 'block', { data: answer, author: 'ai', y: 80 }),
    ),
    camera: { x: 1, y: 2, zoom: 3 },
    thread: [{ id: 'm', role: 'user', text: 'Why <b>?', createdAt: '2026-12-23T00:00:00Z' }],
    saves: [{ page: 'secret-page', count: 4 }],
  };
}

function storePicture(): Promise<string> {
  return repositories.assets.put(new Blob([PNG], { type: 'image/png' }), {
    contentType: 'image/png',
  });
}

async function createDocument(
  title: string,
  folderId: string | null,
  content = contentOf(text('text', `Text of ${title}`)),
): Promise<string> {
  const { id } = await repositories.workspace.createDocument({
    kind: 'draft',
    title,
    folderId,
    content,
  });
  return id;
}

async function createFolder(name: string, parentId: string | null = null): Promise<string> {
  return (await repositories.workspace.createFolder({ name, parentId })).id;
}

function readLibrary(entries: Record<string, Uint8Array>): ArchivedLibrary {
  return JSON.parse(strFromU8(entries[LIBRARY_PATH] ?? new Uint8Array())) as ArchivedLibrary;
}

describe('a download of everything', () => {
  it('has a page, a text, pictures and the original files of each document', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T12:00:00Z') });
    const folderId = await createFolder('Algebra: 1/2');
    await createDocument('Sets', folderId, richContent(await storePicture()));
    const account = { email: 'a@b.co' };
    await repositories.study.addSession({
      id: 'session',
      notebookId: folderId,
      title: 'Exam in January',
      plan: 'freestyle',
      startsAt: '2026-12-23T09:00:00.000Z',
      plannedMinutes: null,
      goals: [],
      studiedSeconds: 600,
      reviewedAt: null,
    });
    const { file, incomplete } = await writeArchive(repositories, { kind: 'backup', account });
    vi.useRealTimers();

    expect(incomplete).toEqual([]);
    const entries = await unpack(file);
    const read = (path: string) => strFromU8(entries[path] ?? new Uint8Array());
    expect(entries['files/Sets.png']).toEqual(PNG);
    expect(entries['documents/Algebra 1 2/Sets.png']).toEqual(NORMAL_PICTURE);
    expect(entries['documents/Algebra 1 2/Sets - ai.png']).toEqual(AI_PICTURE);

    const page = read('documents/Algebra 1 2/Sets.html');
    expect(page).toContain('x &lt; 1');
    expect(page).toContain('Why &lt;b&gt;?');
    expect(page).toContain('href="../../files/Sets.png"');
    expect(page).toContain('href="Sets.md"');
    expect(page).toContain(`InnKI ${env.appVersion}, on 2026-12-23`);

    const markdown = read('documents/Algebra 1 2/Sets.md');
    expect(markdown).toContain('# Sets');
    expect(markdown).toContain('$x = 0$');
    expect(markdown).toContain('- File: [../../files/Sets.png]');
    expect(markdown).toContain('[AI highlighted](Sets%20-%20ai.png)');

    expect(read('README.txt')).toContain(`InnKI ${env.appVersion}, downloaded on 2026-12-23`);
    expect(read('account.json')).toContain('a@b.co');
    expect(read('study.json')).toContain('Exam in January');
    expect(allText(entries)).not.toContain('secret-page');
  });

  it('names documents that lack a file, and keeps everything else of them', async () => {
    await createDocument('Broken', null, richContent('gone', await storePicture()));
    await createDocument('Sets', null);
    const { file, incomplete } = await writeArchive(repositories, BACKUP);
    const entries = await unpack(file);
    expect(incomplete).toEqual(['Broken']);
    expect(strFromU8(entries['documents/Broken.html'] ?? new Uint8Array())).toContain('x &lt; 1');
    expect(Object.keys(entries)).toContain('files/Broken.png');
    expect(Object.keys(entries)).toContain('documents/Sets.html');
  });

  it('names documents that cannot be read', async () => {
    const id = await createDocument('Broken', null);
    await createDocument('Sets', null);
    const load = repositories.workspace.loadContent.bind(repositories.workspace);
    vi.spyOn(repositories.workspace, 'loadContent').mockImplementation((documentId) =>
      documentId === id ? Promise.reject(new Error('offline')) : load(documentId),
    );
    const { file, incomplete } = await writeArchive(repositories, BACKUP);
    expect(incomplete).toEqual(['Broken']);
    expect(readLibrary(await unpack(file)).documents.map(({ title }) => title)).toEqual(['Sets']);
  });
});

describe('a shared file', () => {
  it('has nothing in it about the account, or about what is not shared', async () => {
    const privateId = await createFolder('Medical records');
    const folderId = await createFolder('Linear algebra', privateId);
    await createDocument('Secret diary', privateId);
    const assetId = await storePicture();
    const id = await createDocument('Eigenvalues', folderId, richContent(assetId));
    // Fields that a storage adds.
    const { workspace } = repositories;
    const [folders, documents] = [await workspace.listFolders(), await workspace.listDocuments()];
    const secret = { accountId: 'secret-account', ownerId: 'secret-owner' };
    vi.spyOn(workspace, 'listFolders').mockResolvedValue(folders.map((f) => ({ ...f, ...secret })));
    vi.spyOn(workspace, 'listDocuments').mockResolvedValue(
      documents.map((document) => ({ ...document, ...secret })),
    );

    const selection = { documentIds: [id] };
    const { file } = await writeArchive(repositories, { kind: 'share', selection });
    const entries = await unpack(file);
    expect(Object.keys(entries)).toContain('documents/Eigenvalues.md');
    expect(Object.keys(entries)).toContain('files/Eigenvalues.png');
    expect(Object.keys(entries)).not.toContain('account.json');
    expect(Object.keys(entries)).not.toContain('study.json');
    const everything = allText(entries);
    expect(everything).toContain('x < 1');
    for (const hidden of [
      'Medical records',
      'Linear algebra',
      'Secret diary',
      'secret-',
      id,
      folderId,
      assetId,
    ]) {
      expect(everything).not.toContain(hidden);
    }
  });

  it('has a chosen folder with all that is in it at the top, whatever else is chosen in it', async () => {
    const outer = await createFolder('Private');
    const algebra = await createFolder('Algebra', outer);
    const proofs = await createFolder('Proofs', algebra);
    const matrices = await createDocument('Matrices', proofs);
    await createDocument('Sets', algebra);
    const essay = await createDocument('Essay', outer);
    await createDocument('Diary', outer);

    const selection = { folderIds: [algebra, proofs], documentIds: [matrices, essay] };
    const { file } = await writeArchive(repositories, { kind: 'share', selection });
    const entries = await unpack(file);
    const paths = Object.keys(entries).filter((path) => path.endsWith('.md'));
    expect(paths.toSorted()).toEqual([
      'documents/Algebra/Proofs/Matrices.md',
      'documents/Algebra/Sets.md',
      'documents/Essay.md',
    ]);

    const { folders, documents } = readLibrary(entries);
    const nameOf = (id: string | null) => folders.find((folder) => folder.id === id)?.name ?? null;
    const parentOf = Object.fromEntries(folders.map((f) => [f.name, nameOf(f.parentId)]));
    const folderOf = Object.fromEntries(documents.map((d) => [d.title, nameOf(d.folderId)]));
    expect(parentOf).toEqual({ Algebra: null, Proofs: 'Algebra' });
    expect(folderOf).toEqual({ Matrices: 'Proofs', Sets: 'Algebra', Essay: null });
  });
});

it('leaves out earlier versions and what was deleted, together with their files', async () => {
  const { workspace, history } = repositories;
  const id = await createDocument('Sets', null, richContent(await storePicture()));
  const [oldPicture, deletedPicture] = [await storePicture(), await storePicture()];
  const { scene } = contentOf(text('old', 'SECRET of an old version'), image('old', oldPicture));
  await history.saveVersion({ documentId: id, reason: 'open', scene });
  const folderId = await createFolder('SECRET folder');
  await createDocument('SECRET', folderId, contentOf(image('deleted', deletedPicture)));
  await history.trashFolder(folderId);
  await history.trashDocument(await createDocument('Another SECRET', null));

  const selection = { documentIds: (await workspace.listDocuments()).map((d) => d.id) };
  for (const mode of [BACKUP, { kind: 'share', selection } as const]) {
    const entries = await unpack((await writeArchive(repositories, mode)).file);
    expect(Object.keys(entries).filter((path) => path.startsWith('files/'))).toHaveLength(1);
    expect(allText(entries)).toContain('Sets');
    for (const hidden of ['SECRET', oldPicture, deletedPicture]) {
      expect(allText(entries)).not.toContain(hidden);
    }
  }
});

it('turns titles into file names that every system accepts', () => {
  const names = new PathNames();
  expect(names.reserve('d/', 'a/b: c?', '.html')).toBe('d/a b c.html');
  expect(names.reserve('d/', 'Notes', '.html')).toBe('d/Notes.html');
  expect(names.reserve('d/', 'notes', '.html')).toBe('d/notes (2).html');
  expect(names.reserve('d/', '../..')).toBe('d/Untitled');
});

it('recognizes archives by their name or type', () => {
  expect(isArchiveFile({ name: 'Notes.innki', type: '' })).toBe(true);
  expect(isArchiveFile({ name: 'Backup.ZIP', type: '' })).toBe(true);
  expect(isArchiveFile({ name: 'Backup', type: 'application/zip' })).toBe(true);
  expect(isArchiveFile({ name: 'Sheet.pdf', type: 'application/pdf' })).toBe(false);
});
