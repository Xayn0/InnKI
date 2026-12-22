import type { PDFDocumentProxy } from 'pdfjs-dist';
import { describe, expect, it, vi } from 'vitest';
import { PdfDocuments } from './PdfDocuments';

function setup() {
  const closed: string[] = [];
  const load = vi.fn(async (assetId: string) => {
    const document = {
      getPage: async (pageNumber: number) => `${assetId} page ${pageNumber}`,
      loadingTask: { destroy: async () => void closed.push(assetId) },
    };
    return document as unknown as PDFDocumentProxy;
  });
  return { documents: new PdfDocuments(load), load, closed };
}

const noop = async () => {};

describe('PdfDocuments', () => {
  it('opens a document once for several pages', async () => {
    const { documents, load } = setup();
    const pages = await Promise.all([
      documents.withPage('a', 1, async (page) => page),
      documents.withPage('a', 2, async (page) => page),
    ]);
    expect(pages).toEqual(['a page 1', 'a page 2']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('closes the least recently used document beyond the limit', async () => {
    const { documents, closed } = setup();
    for (const id of ['a', 'b', 'c', 'a', 'd']) await documents.withPage(id, 1, noop);
    await vi.waitFor(() => expect(closed).toEqual(['b']));
  });

  it('never closes a document that is in use', async () => {
    const { documents, closed } = setup();
    let finish = () => {};
    const busy = documents.withPage('a', 1, () => new Promise<void>((done) => (finish = done)));
    for (const id of ['b', 'c', 'd']) await documents.withPage(id, 1, noop);
    await vi.waitFor(() => expect(closed).toEqual(['b']));
    finish();
    await busy;
    expect(closed).toEqual(['b']);
  });

  it('loads again after a failed load', async () => {
    const { documents, load } = setup();
    load.mockRejectedValueOnce(new Error('offline'));
    await expect(documents.withPage('a', 1, noop)).rejects.toThrow('offline');
    await expect(documents.withPage('a', 1, async (page) => page)).resolves.toBe('a page 1');
  });
});
