import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sizeBlock } from '@/features/blocks';
import { createTestRepositories } from '@/services/persistence/testFixtures';
import type { Repositories } from '@/services/persistence';
import { ONENOTE_LIMITS } from '../model/limits';
import type { ParsedPage } from '../model/parsedSection';
import { parsedImage, parsedPage, parsedParagraph } from '../testFixtures';
import type { ReadingMessage } from '../worker/protocol';
import { readInWorker } from '../worker/readInWorker';
import { importOneNoteFile } from './importOneNoteFile';

vi.mock('../worker/readInWorker', () => ({ readInWorker: vi.fn() }));
// Measuring needs a browser.
vi.mock('@/features/blocks', async (original) => ({
  ...(await original<object>()),
  sizeBlock: vi.fn(),
}));

let repositories: Repositories;
let importing: AbortController;

beforeEach(() => {
  repositories = createTestRepositories();
  importing = new AbortController();
  vi.mocked(sizeBlock).mockResolvedValue({ width: 300, height: 100 });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 80, height: 60, close: () => {} }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function section(name: string, pages: ParsedPage[], groups: string[] = []): ReadingMessage {
  const parsed = { name, pages, skipped_pages: 0 };
  return { type: 'section', index: 0, total: 2, groups, section: parsed, images: [] };
}

/** Imports a file in which the worker finds the given things. An error ends its work. */
function importFile(news: Array<ReadingMessage | Error>, name = 'Maths.onepkg') {
  vi.mocked(readInWorker).mockImplementation(async function* () {
    for (const message of news) {
      if (message instanceof Error) throw message;
      yield message;
    }
  });
  return importOneNoteFile(new File(['x'], name), repositories, {
    parentFolderId: null,
    signal: importing.signal,
    onProgress: () => {},
  });
}

/** "folder/folder/document" for every document, in no particular order. */
async function documentPaths(): Promise<string[]> {
  const folders = new Map((await repositories.workspace.listFolders()).map((f) => [f.id, f]));
  const pathOf = (id: string | null): string => {
    const folder = id === null ? undefined : folders.get(id);
    return folder ? `${pathOf(folder.parentId)}${folder.name}/` : '';
  };
  const documents = await repositories.workspace.listDocuments();
  return documents.map(({ folderId, title }) => pathOf(folderId) + title).toSorted();
}

it('makes folders of the notebook, its groups and sections, and drafts of the pages', async () => {
  await repositories.workspace.createFolder({ name: 'Maths', parentId: null });
  const summary = await importFile([
    section('Sets', [parsedPage({ title: 'Page' }), parsedPage({ title: 'Page' })]),
    section('Rings', [parsedPage({ title: 'Page' })], ['Algebra']),
    section('Groups', [parsedPage({ title: 'Page' })], ['Algebra']),
  ]);
  expect(await documentPaths()).toEqual([
    'Maths 2/Algebra/Groups/Page',
    'Maths 2/Algebra/Rings/Page',
    'Maths 2/Sets/Page',
    'Maths 2/Sets/Page 2',
  ]);
  expect(summary).toMatchObject({ importedPages: 4, cancelled: false });
  expect(summary.firstDocumentId).not.toBeNull();
  expect(summary.expandedFolderIds).toHaveLength(5);
});

it('stores pictures, and leaves out those that nobody can see', async () => {
  const pictures = parsedPage({
    images: [parsedImage(), parsedImage({ image_index: 1 })],
  });
  vi.stubGlobal('createImageBitmap', async ({ size }: Blob) => {
    if (size === 0) throw new Error('No picture');
    return { width: 80, height: 60, close: () => {} };
  });
  const message = section('Sets', [pictures]);
  if (message.type === 'section') message.images = [new ArrayBuffer(3), new ArrayBuffer(0)];
  const { firstDocumentId, skippedImages } = await importFile([message]);
  expect(skippedImages).toBe(1);
  const { scene } = await repositories.workspace.loadContent(firstDocumentId ?? '');
  expect(Object.values(scene.elements)).toMatchObject([{ type: 'image', width: 80, height: 60 }]);
});

it('counts what is left out, and goes on', async () => {
  const summary = await importFile([
    { type: 'too-many-sections', leftOut: 3 },
    { type: 'unreadable-section', isEncrypted: true },
    { type: 'unreadable-section', isEncrypted: false },
    section('Empty', []),
    section('Sets', [
      parsedPage({
        skipped: { audio: 1, video: 2, attachments: 3, images: 4, other: 5 },
        truncated_strokes: true,
      }),
    ]),
  ]);
  expect(summary).toMatchObject({
    importedPages: 1,
    truncatedSections: 3,
    skippedEncryptedSections: 1,
    skippedDamagedSections: 1,
    skippedAudio: 1,
    skippedVideo: 2,
    skippedAttachments: 3,
    skippedImages: 4,
    skippedOther: 5,
    truncatedStrokesPages: 1,
  });
  expect(await documentPaths()).toEqual(['Maths/Sets/Lecture 1']);
});

it('stops at the limit of pages', async () => {
  const pages = Array.from({ length: ONENOTE_LIMITS.maxPagesTotal + 2 }, () => parsedPage());
  const summary = await importFile([section('Long', pages), section('More', [parsedPage()])]);
  expect(summary).toMatchObject({
    importedPages: ONENOTE_LIMITS.maxPagesTotal,
    truncatedPages: 3,
  });
});

it('skips a page that is too large for an account, with its pictures', async () => {
  const deleteAsset = vi.spyOn(repositories.assets, 'delete');
  const text = 'x'.repeat(ONENOTE_LIMITS.maxDraftContentBytes);
  const blocks = [parsedParagraph(text)];
  const large = parsedPage({
    images: [parsedImage()],
    outlines: [{ offset_x: 0, offset_y: 0, max_width: null, blocks }],
  });
  const summary = await importFile([section('Sets', [large, parsedPage()])]);
  expect(summary).toMatchObject({ importedPages: 1, skippedTooLargePages: 1 });
  expect(deleteAsset).toHaveBeenCalledOnce();
});

it('does not call a page damaged that could not be stored', async () => {
  vi.spyOn(repositories.workspace, 'createDocument').mockRejectedValueOnce(new Error('offline'));
  const summary = await importFile([section('Sets', [parsedPage(), parsedPage()])]);
  expect(summary).toMatchObject({ importedPages: 1, unsavedPages: 1, skippedDamagedPages: 0 });
});

it('keeps what was imported when the worker fails or the user cancels', async () => {
  const failed = await importFile([section('Sets', [parsedPage()]), new Error('broken')]);
  expect(failed).toMatchObject({ importedPages: 1, skippedDamagedSections: 1, cancelled: false });

  const create = repositories.workspace.createDocument.bind(repositories.workspace);
  vi.spyOn(repositories.workspace, 'createDocument').mockImplementation(async (input) => {
    importing.abort();
    return create(input);
  });
  const cancelled = await importFile([section('Sets', [parsedPage(), parsedPage()])]);
  expect(cancelled).toMatchObject({ importedPages: 1, cancelled: true });
});

it.each([
  ['with nothing to read', 'Maths.zip', [new Error('No sections')], 'No sections'],
  ['of another type', 'Maths.pdf', [], 'Unsupported file type'],
])('refuses a file %s', async (_, name, news, message) => {
  await expect(importFile(news, name)).rejects.toThrow(message);
  expect(await repositories.workspace.listFolders()).toEqual([]);
});
