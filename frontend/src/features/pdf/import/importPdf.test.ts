import type { PDFDocumentProxy } from 'pdfjs-dist';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetStore } from '@/services/persistence/types';
import { openPdf } from '../document/pdfjs';
import { importPdf } from './importPdf';

// pdf.js needs a real browser, so these tests replace the one module that wraps it.
vi.mock('../document/pdfjs', () => ({ openPdf: vi.fn() }));

const destroy = vi.fn(async () => {});

/** A document whose pages report the given sizes in points, as pdf.js viewports do. */
function fakeDocument(sizes: Array<[number, number]>): PDFDocumentProxy {
  return {
    numPages: sizes.length,
    loadingTask: { destroy },
    getPage: async (pageNumber: number) => ({
      getViewport: ({ scale }: { scale: number }) => {
        const [width, height] = sizes[pageNumber - 1] ?? [0, 0];
        return { width: width * scale, height: height * scale };
      },
    }),
  } as unknown as PDFDocumentProxy;
}

function pdfFile(name = 'Sheet 3.PDF'): File {
  return new File(['%PDF-1.7 ...'], name);
}

const assets = {
  put: vi.fn(async () => 'asset-1'),
  get: vi.fn(),
  delete: vi.fn(),
} satisfies AssetStore;

describe('importPdf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('stores the file and returns a scene at 96 units per inch', async () => {
    const letter: [number, number] = [612, 792];
    vi.mocked(openPdf).mockResolvedValue(fakeDocument([letter, letter]));
    const file = pdfFile();
    const imported = await importPdf(file, assets);

    expect(assets.put).toHaveBeenCalledWith(file, { contentType: 'application/pdf' });
    expect(imported).toMatchObject({ assetId: 'asset-1', title: 'Sheet 3', pageCount: 2 });
    const [first] = Object.values(imported.scene.elements);
    expect(first).toMatchObject({ width: 816, height: 1056 });
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('rejects files that are not PDFs without opening them', async () => {
    const file = new File(['GIF89a'], 'renamed.pdf');
    await expect(importPdf(file, assets)).rejects.toMatchObject({ code: 'not-a-pdf' });
    expect(openPdf).not.toHaveBeenCalled();
  });

  it.each([
    ['PasswordException', 'password-protected'],
    ['InvalidPDFException', 'corrupt'],
    ['TypeError', 'unavailable'],
  ])('maps %s to "%s" and stores nothing', async (name, code) => {
    vi.mocked(openPdf).mockRejectedValue(Object.assign(new Error(name), { name }));
    await expect(importPdf(pdfFile(), assets)).rejects.toMatchObject({ code });
    expect(assets.put).not.toHaveBeenCalled();
  });

  it('reports a PDF with an unreadable page as corrupt and closes it', async () => {
    const document = fakeDocument([[612, 792]]);
    document.getPage = async () => {
      throw new Error('bad page');
    };
    vi.mocked(openPdf).mockResolvedValue(document);
    await expect(importPdf(pdfFile(), assets)).rejects.toMatchObject({ code: 'corrupt' });
    expect(assets.put).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledOnce();
  });
});
