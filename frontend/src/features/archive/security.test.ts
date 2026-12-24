/**
 * Archives that somebody made to do harm: they must be refused with a clear message, and nothing of them may
 * stay. Bombs whose headers lie are tested in shared/lib/readZip.test.ts.
 */
import { strToU8 } from 'fflate';
import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasElement } from '@/features/canvas';
import type { DocumentContent, Repositories } from '@/services/persistence';
import { createTestRepositories } from '@/services/persistence/testFixtures';
import { LIBRARY_PATH } from './format';
import { ARCHIVE_LIMITS, type ArchiveLimits } from './limits';
import { readArchive, type ReadArchiveOptions } from './readArchive';
import {
  archiveOf,
  contentOf,
  element,
  image,
  PDF,
  PNG,
  stroke,
  text,
  zipOf,
} from './testFixtures';

const LIMITS: ArchiveLimits = {
  ...ARCHIVE_LIMITS,
  maxPackedBytes: 512 * 1024,
  maxUnpackedBytes: 256 * 1024,
  maxJsonBytes: 128 * 1024,
  maxFileBytes: 1024,
  maxEntries: 50,
  maxFolders: 30,
  maxDocuments: 30,
  maxFolderDepth: 10,
  maxElementsPerDocument: 50,
  maxPointsPerStroke: 50,
  maxTotalStrokePoints: 100,
  maxThreadMessages: 5,
  maxMessageChars: 100,
};

let repositories: Repositories;

beforeEach(() => {
  repositories = createTestRepositories();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function expectRefusal(file: Blob, message: string, options?: ReadArchiveOptions) {
  const put = vi.spyOn(repositories.assets, 'put');
  const reading = readArchive(file, repositories, { limits: LIMITS, ...options });
  await expect(reading).rejects.toThrow(message);
  expect(put).not.toHaveBeenCalled();
  expect(await repositories.workspace.listFolders()).toEqual([]);
  expect(await repositories.workspace.listDocuments()).toEqual([]);
}

/** An archive with one document. */
function documentOf(content: object | string): Blob {
  return archiveOf({ documents: [{ id: 'd', title: 'Notes' }] }, { d: content });
}

const NUMBERS = Array.from({ length: 60 }, (_, index) => index);
const LONG_STROKE = NUMBERS.flatMap(() => [1, 1, 0.5]);

function manyStrokes(): CanvasElement[] {
  const points = LONG_STROKE.slice(0, 40 * 3);
  return ['a', 'b', 'c'].map((id) => stroke(id, { points }));
}

function threadOf(...texts: string[]): DocumentContent {
  const thread = texts.map((message) => ({
    id: 'm',
    role: 'user' as const,
    text: message,
    createdAt: '2026-12-23T00:00:00Z',
  }));
  return { ...contentOf(), thread };
}

it.each([
  ['a large file', new Blob([new Uint8Array(LIMITS.maxPackedBytes + 1)]), 'too large'],
  [
    'a bomb',
    zipOf({ 'innki/bomb.json': new Uint8Array(LIMITS.maxUnpackedBytes + 1) }),
    'too large',
  ],
  ['a large library', zipOf({ [LIBRARY_PATH]: ' '.repeat(LIMITS.maxJsonBytes + 1) }), 'too large'],
  ['many entries', zipOf(Object.fromEntries(NUMBERS.map((n) => [`${n}`, 'x']))), 'too many items'],
  [
    'many folders',
    archiveOf({ folders: NUMBERS.map((n) => ({ id: `${n}`, name: 'F' })) }),
    'too many folders',
  ],
  ['many documents', archiveOf({ documents: NUMBERS }), 'too many documents'],
  [
    'many elements',
    documentOf(contentOf(...NUMBERS.map((n) => text(`${n}`, 'a')))),
    'too many items',
  ],
  [
    'a long stroke',
    documentOf(contentOf(stroke('s', { points: LONG_STROKE }))),
    'too many stroke points',
  ],
  ['many strokes', documentOf(contentOf(...manyStrokes())), 'too many stroke points'],
  ['a long conversation', documentOf(threadOf(...'abcdef')), 'too many conversation messages'],
  ['a long message', documentOf(threadOf('a'.repeat(101))), 'message in this file is too large'],
  ['deep JSON', documentOf(`${'{"a":'.repeat(12_000)}1${'}'.repeat(12_000)}`), 'nested too deeply'],
  ['no scene', documentOf({}), 'damaged'],
  ['broken JSON', documentOf('{'), 'damaged'],
])('refuses an archive with %s', (_, file, message) => expectRefusal(file, message));

it('does not count brackets in a text as levels of JSON', async () => {
  const file = documentOf(contentOf(text('t', `"\\${'['.repeat(LIMITS.maxJsonDepth + 1)}`)));
  expect((await readArchive(file, repositories, { limits: LIMITS })).documents).toHaveLength(1);
});

it.each([
  '../outside.txt',
  'files/../../etc/passwd',
  '/absolute/path.txt',
  'files\\backslash.png',
  'C:/windows/evil.txt',
])('refuses an archive with the path %s', (path) =>
  expectRefusal(zipOf({ [path]: 'evil' }), 'invalid path'),
);

it('refuses ids and addresses that lead somewhere else', async () => {
  await expectRefusal(archiveOf({ documents: [{ id: '../evil', title: 'X' }] }), 'invalid path');
  const files = [{ id: 'f', path: LIBRARY_PATH, contentType: 'image/png' }];
  await expectRefusal(archiveOf({ files }), 'invalid attachment path');
});

it('refuses folders that are nested too deeply or in a circle', async () => {
  const chain = NUMBERS.slice(0, LIMITS.maxFolderDepth + 1).map((n) => ({
    id: `${n}`,
    parentId: `${n + 1}`,
    name: 'Level',
  }));
  await expectRefusal(archiveOf({ folders: chain }), 'nested too deeply');
  const circle = [
    { id: 'a', parentId: 'b', name: 'A' },
    { id: 'b', parentId: 'a', name: 'B' },
  ];
  await expectRefusal(archiveOf({ folders: circle }), 'invalid folders');
});

it('allows as many levels of folders as the limit says, in any order', async () => {
  // The parent of the last one is missing, so that one is at the top.
  const folders = NUMBERS.slice(0, LIMITS.maxFolderDepth).map((n) => ({
    id: `${n}`,
    parentId: `${n + 1}`,
    name: 'Level',
  }));
  const file = archiveOf({ folders, documents: [{ id: 'd', title: 'X' }] }, { d: contentOf() });
  await readArchive(file, repositories, { limits: LIMITS });
  expect(await repositories.workspace.listFolders()).toHaveLength(LIMITS.maxFolderDepth);
});

const SVG = '<svg onload="alert(1)"/>';
const WEB_PAGE = '<html><script>alert(1)</script></html>';

it.each([
  ['an SVG', SVG, 'image/svg+xml', 'unsupported file type'],
  ['an SVG that is called a PNG', SVG, 'image/png', 'invalid or unsupported'],
  ['a web page', WEB_PAGE, '', 'invalid or unsupported'],
  ['a PDF', PDF, 'image/png', 'invalid or unsupported'],
  ['a file that is too large', new Uint8Array(LIMITS.maxFileBytes + 1), 'image/png', 'too large'],
])('refuses %s as a picture', async (_, bytes, contentType, message) => {
  const file = archiveOf(
    {
      documents: [{ id: 'd', title: 'Pic' }],
      files: [{ id: 'f', path: 'files/evil.png', contentType }],
    },
    { d: contentOf(image('i', 'f')) },
    { 'files/evil.png': bytes },
  );
  await expectRefusal(file, message);
});

function pdfArchive(bytes: Uint8Array | string, contentType = 'application/pdf'): Blob {
  const page = element('page', 'pdf-page', { assetId: 'f', pageNumber: 1 });
  return archiveOf(
    {
      documents: [{ id: 'd', kind: 'pdf', title: 'Sheet', assetId: 'f' }],
      files: [{ id: 'f', path: 'files/f.pdf', contentType }],
    },
    { d: contentOf(page) },
    { 'files/f.pdf': bytes },
  );
}

it.each([
  ['a web page', WEB_PAGE, undefined, 'PDF in this file is invalid'],
  ['a web page with a PDF in it', new Uint8Array([...strToU8(WEB_PAGE), ...PDF]), '', 'is invalid'],
  ['a picture', PNG, '', 'PDF in this file is invalid'],
  ['a PDF without an end', PDF.subarray(0, -8), '', 'PDF in this file is invalid'],
  ['a PDF of another type', PDF, 'text/html', 'invalid file type'],
])('refuses %s as a PDF', (_, bytes, contentType, message) =>
  expectRefusal(pdfArchive(bytes, contentType), message),
);

it('refuses a PDF that cannot be opened', () =>
  expectRefusal(pdfArchive(PDF), 'PDF in this file is invalid', {
    verifyPdf: () => Promise.reject(new Error('InvalidPDFException')),
  }));

it('refuses a file that is a picture and a PDF at once', () => {
  const page = element('page', 'pdf-page', { assetId: 'f', pageNumber: 1 });
  return expectRefusal(documentOf(contentOf(page, image('i', 'f'))), 'conflicting types');
});
