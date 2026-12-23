/**
 * Adversarial tests attacking archive opening: zip bombs (including forged headers), path
 * traversal, deep folder nesting and cycles, deeply nested JSON, excessive elements and stroke
 * points, wrong attachment types (SVG/HTML), and false PDFs.
 */
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyScene } from '@/features/canvas';
import { getRepositories } from '@/services/persistence';
import { LIBRARY_PATH } from './format';
import { ARCHIVE_LIMITS, type ArchiveLimits } from './limits';
import { readArchive } from './readArchive';

const quietly = () => {};
const repositories = getRepositories();
const { workspace, assets } = repositories;

const MINIMAL_PDF = strToU8(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\ntrailer\n<< /Size 1 >>\nstartxref\n0\n%%EOF\n',
);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
]);

function makeZip(entries: Record<string, Uint8Array | string>): Blob {
  const mapped: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(entries)) {
    mapped[path] = typeof data === 'string' ? strToU8(data) : data;
  }
  return new Blob([new Uint8Array(zipSync(mapped))]);
}

function makeArchive(
  library: object,
  docs: Record<string, object | string>,
  extra: Record<string, Uint8Array | string> = {},
): Blob {
  const entries: Record<string, Uint8Array | string> = {
    [LIBRARY_PATH]: JSON.stringify(library),
    ...extra,
  };
  for (const [id, content] of Object.entries(docs)) {
    entries[`innki/${id}.json`] = typeof content === 'string' ? content : JSON.stringify(content);
  }
  return makeZip(entries);
}

const TIGHT_LIMITS: ArchiveLimits = {
  ...ARCHIVE_LIMITS,
  maxPackedBytes: 512 * 1024,
  maxUnpackedBytes: 256 * 1024,
  maxJsonBytes: 128 * 1024,
  maxFileBytes: 128 * 1024,
  maxEntries: 50,
  maxFolders: 30,
  maxDocuments: 30,
  maxFolderDepth: 10,
  maxElementsPerDocument: 50,
  maxPointsPerStroke: 50,
  maxTotalStrokePoints: 100,
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(quietly);
  for (const { id } of await workspace.listDocuments()) await workspace.deleteDocument(id);
  for (const { id } of await workspace.listFolders()) await workspace.deleteFolder(id);
});

describe('hostile archive attacks', () => {
  it('stops a zip bomb whose declared unpacked size exceeds the budget', async () => {
    // 1 MB of zeros compresses to ~1 KB, exceeding TIGHT_LIMITS.maxUnpackedBytes (256 KB).
    const bomb = makeZip({
      [LIBRARY_PATH]: JSON.stringify({
        format: 'innki',
        version: 1,
        folders: [],
        documents: [],
        files: [],
      }),
      'innki/bomb.json': new Uint8Array(1024 * 1024),
    });
    expect(bomb.size).toBeLessThan(10_000);
    await expect(readArchive(bomb, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'too large',
    );
  });

  it('stops a liar zip bomb whose header forges a tiny uncompressed size', async () => {
    // Compress 512 KB of zeros into ~1 KB, then overwrite the central directory uncompressed size
    // field (offset +24 from PK\x01\x02) to lie and claim only 16 bytes!
    const raw = zipSync({
      [LIBRARY_PATH]: new Uint8Array(512 * 1024),
    });
    const forged = new Uint8Array(raw);
    const view = new DataView(forged.buffer, forged.byteOffset, forged.byteLength);
    let patched = 0;
    for (let i = 0; i <= forged.byteLength - 46; i += 1) {
      if (view.getUint32(i, true) === 0x02014b50) {
        view.setUint32(i + 24, 16, true);
        patched += 1;
      }
      if (view.getUint32(i, true) === 0x04034b50) {
        view.setUint32(i + 22, 16, true);
      }
    }
    expect(patched).toBe(1);

    await expect(
      readArchive(new Blob([forged]), repositories, { limits: TIGHT_LIMITS }),
    ).rejects.toThrow('too large');
  });

  it('rejects oversized packed files before reading', async () => {
    const tooBig = new Blob([new Uint8Array(1024)]);
    await expect(
      readArchive(tooBig, repositories, { limits: { ...TIGHT_LIMITS, maxPackedBytes: 512 } }),
    ).rejects.toThrow('too large');
  });

  it('rejects archives with too many entries', async () => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < 60; i += 1) entries[`files/f${i}.txt`] = 'x';
    await expect(
      readArchive(makeZip(entries), repositories, { limits: TIGHT_LIMITS }),
    ).rejects.toThrow('too many items');
  });

  it.each([
    ['../outside.txt'],
    ['files/../../etc/passwd'],
    ['/absolute/path.txt'],
    ['files\\backslash.png'],
    ['C:/windows/evil.txt'],
  ])('rejects path traversal entry %s', async (badPath) => {
    const zip = makeZip({
      [LIBRARY_PATH]: JSON.stringify({
        format: 'innki',
        version: 1,
        folders: [],
        documents: [],
        files: [],
      }),
      [badPath]: 'evil',
    });
    await expect(readArchive(zip, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'invalid path',
    );
  });

  it('rejects document ids or attachment paths escaping their directory', async () => {
    const badDocId = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [],
        documents: [{ id: '../evil', folderId: null, kind: 'draft', title: 'X' }],
        files: [],
      },
      {},
    );
    await expect(readArchive(badDocId, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'invalid path',
    );

    const badFilePath = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [],
        documents: [{ id: 'd1', folderId: null, kind: 'draft', title: 'X' }],
        files: [{ id: 'f1', path: 'innki/library.json', contentType: 'image/png' }],
      },
      { d1: { scene: createEmptyScene(), camera: null, thread: [] } },
    );
    await expect(readArchive(badFilePath, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'invalid attachment path',
    );
  });

  it('rejects very deep folder nesting and folder cycles and leaves nothing behind', async () => {
    const deepFolders = Array.from({ length: 15 }, (_, index) => ({
      id: `f${index}`,
      parentId: index === 0 ? null : `f${index - 1}`,
      name: `Level ${index}`,
    }));
    const deep = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: deepFolders,
        documents: [{ id: 'd1', folderId: 'f14', kind: 'draft', title: 'Deep' }],
        files: [],
      },
      { d1: { scene: createEmptyScene(), camera: null, thread: [] } },
    );
    await expect(readArchive(deep, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'nested too deeply',
    );
    expect(await workspace.listFolders()).toEqual([]);

    const cyclic = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [
          { id: 'a', parentId: 'b', name: 'A' },
          { id: 'b', parentId: 'a', name: 'B' },
        ],
        documents: [{ id: 'd1', folderId: 'a', kind: 'draft', title: 'Loop' }],
        files: [],
      },
      { d1: { scene: createEmptyScene(), camera: null, thread: [] } },
    );
    await expect(readArchive(cyclic, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'invalid folders',
    );
    expect(await workspace.listFolders()).toEqual([]);
  });

  it('handles deeply nested JSON without crashing', async () => {
    const deepJson = `${'{"a":'.repeat(12_000)}1${'}'.repeat(12_000)}`;
    const archive = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [],
        documents: [{ id: 'd1', folderId: null, kind: 'draft', title: 'Nested' }],
        files: [],
      },
      { d1: deepJson },
    );
    await expect(readArchive(archive, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'nested too deeply',
    );
    expect(await workspace.listDocuments()).toEqual([]);
  });

  it('rejects a huge number of elements and oversized stroke point arrays', async () => {
    const elements: Record<string, object> = {};
    const order: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      const id = `e${i}`;
      order.push(id);
      elements[id] = {
        id,
        type: 'text',
        author: 'user',
        createdAt: 0,
        x: 0,
        y: i * 20,
        width: 50,
        height: 20,
        text: 'a',
        fontSize: 16,
        color: 'ink.default',
      };
    }
    const manyElements = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [],
        documents: [{ id: 'd1', folderId: null, kind: 'draft', title: 'Huge' }],
        files: [],
      },
      { d1: { scene: { version: 1, paper: 'dots', elements, order }, camera: null, thread: [] } },
    );
    await expect(readArchive(manyElements, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'too many items',
    );
    expect(await workspace.listDocuments()).toEqual([]);

    const hugeStroke = makeArchive(
      {
        format: 'innki',
        version: 1,
        folders: [],
        documents: [{ id: 'd1', folderId: null, kind: 'draft', title: 'BigStroke' }],
        files: [],
      },
      {
        d1: {
          scene: {
            version: 1,
            paper: 'dots',
            elements: {
              s1: {
                id: 's1',
                type: 'stroke',
                author: 'user',
                createdAt: 0,
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                tool: 'pen',
                color: 'ink.default',
                size: 3,
                points: Array.from({ length: 60 * 3 }, () => 1),
                simulatePressure: false,
              },
            },
            order: ['s1'],
          },
          camera: null,
          thread: [],
        },
      },
    );
    await expect(readArchive(hugeStroke, repositories, { limits: TIGHT_LIMITS })).rejects.toThrow(
      'too many stroke points',
    );
  });

  it('rejects SVG, HTML and wrong-type attachments without writing them to assets', async () => {
    const putSpy = vi.spyOn(assets, 'put');
    const makeImageArchive = (bytes: Uint8Array | string, contentType: string) =>
      makeArchive(
        {
          format: 'innki',
          version: 1,
          folders: [],
          documents: [{ id: 'd1', folderId: null, kind: 'draft', title: 'Pic' }],
          files: [{ id: 'img1', path: 'files/evil.png', contentType }],
        },
        {
          d1: {
            scene: {
              version: 1,
              paper: 'dots',
              elements: {
                im1: {
                  id: 'im1',
                  type: 'image',
                  author: 'user',
                  createdAt: 0,
                  x: 0,
                  y: 0,
                  width: 100,
                  height: 100,
                  assetId: 'img1',
                },
              },
              order: ['im1'],
            },
            camera: null,
            thread: [],
          },
        },
        { 'files/evil.png': bytes },
      );

    await expect(
      readArchive(makeImageArchive('<svg onload="alert(1)"/>', 'image/svg+xml'), repositories),
    ).rejects.toThrow('unsupported file type');
    await expect(
      readArchive(makeImageArchive('<script>alert(1)</script>', 'image/png'), repositories),
    ).rejects.toThrow('invalid or unsupported');
    await expect(
      readArchive(makeImageArchive(MINIMAL_PDF, 'image/png'), repositories),
    ).rejects.toThrow('invalid or unsupported');

    expect(putSpy).not.toHaveBeenCalled();
    expect(await workspace.listDocuments()).toEqual([]);
  });

  it('rejects false PDFs (HTML, polyglot, PNG, and parser-failing PDFs) without storing assets', async () => {
    const putSpy = vi.spyOn(assets, 'put');
    const makePdfArchive = (bytes: Uint8Array | string, contentType = 'application/pdf') =>
      makeArchive(
        {
          format: 'innki',
          version: 1,
          folders: [],
          documents: [
            {
              id: 'p1',
              folderId: null,
              kind: 'pdf',
              title: 'Fake PDF',
              assetId: 'pdf1',
              pageCount: 1,
            },
          ],
          files: [{ id: 'pdf1', path: 'files/fake.pdf', contentType }],
        },
        {
          p1: {
            scene: {
              version: 1,
              paper: 'blank',
              elements: {
                page1: {
                  id: 'page1',
                  type: 'pdf-page',
                  author: 'user',
                  createdAt: 0,
                  x: 0,
                  y: 0,
                  width: 600,
                  height: 800,
                  assetId: 'pdf1',
                  pageNumber: 1,
                  locked: true,
                },
              },
              order: ['page1'],
            },
            camera: null,
            thread: [],
          },
        },
        { 'files/fake.pdf': bytes },
      );

    await expect(
      readArchive(makePdfArchive('<html><script>alert(1)</script></html>'), repositories),
    ).rejects.toThrow('PDF in this file is invalid');

    await expect(
      readArchive(
        makePdfArchive('<html><script>x</script>%PDF-1.4\n1 0 obj\nendobj\n%%EOF'),
        repositories,
      ),
    ).rejects.toThrow('PDF in this file is invalid');

    await expect(readArchive(makePdfArchive(PNG_BYTES), repositories)).rejects.toThrow(
      'PDF in this file is invalid',
    );

    await expect(
      readArchive(makePdfArchive(MINIMAL_PDF), repositories, {
        verifyPdf: async () => {
          throw new Error('InvalidPDFException');
        },
      }),
    ).rejects.toThrow('PDF in this file is invalid');

    expect(putSpy).not.toHaveBeenCalled();
    expect(await workspace.listDocuments()).toEqual([]);
  });
});
