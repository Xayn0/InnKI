/**
 * Keeps recently used PDFs open, so rendering another page or zoom level does not download and
 * parse the file again. Each open document owns worker threads and a copy of the file, so only a
 * few stay open.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

/** Two for a split view, plus the document most recently switched away from. */
const MAX_OPEN_DOCUMENTS = 3;

interface OpenDocument {
  document: Promise<PDFDocumentProxy>;
  /** Number of callers working with the document. It is never closed while this is above zero. */
  users: number;
}

export class PdfDocuments {
  /** Least recently used first. */
  private readonly open = new Map<string, OpenDocument>();
  private readonly loadDocument: (assetId: string) => Promise<PDFDocumentProxy>;

  constructor(loadDocument: (assetId: string) => Promise<PDFDocumentProxy>) {
    this.loadDocument = loadDocument;
  }

  /** Runs `task` with a page of the PDF. The page must not be used after `task` settles. */
  async withPage<T>(
    assetId: string,
    pageNumber: number,
    task: (page: PDFPageProxy) => Promise<T>,
  ): Promise<T> {
    const entry = this.acquire(assetId);
    try {
      const document = await entry.document;
      return await task(await document.getPage(pageNumber));
    } finally {
      entry.users -= 1;
      this.closeUnused();
    }
  }

  private acquire(assetId: string): OpenDocument {
    const entry = this.open.get(assetId) ?? {
      document: this.loadDocument(assetId),
      users: 0,
    };
    entry.users += 1;
    this.open.delete(assetId);
    this.open.set(assetId, entry);
    // Forget failed loads, so a later attempt (for example back online) starts fresh.
    entry.document.catch(() => {
      if (this.open.get(assetId) === entry) this.open.delete(assetId);
    });
    return entry;
  }

  private closeUnused(): void {
    for (const [assetId, entry] of this.open) {
      if (this.open.size <= MAX_OPEN_DOCUMENTS) return;
      if (entry.users > 0) continue;
      this.open.delete(assetId);
      void entry.document.then((document) => document.loadingTask.destroy());
    }
  }
}
