import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist';
import { PdfImportError } from '../import/importPdf';
import { openPdf } from './pdfjs';

const WORLD_UNITS_PER_POINT = 96 / 72;

export async function readPages<T>(file: Blob, read: (viewport: PageViewport) => T): Promise<T[]> {
  const document = await open(file);
  try {
    return await Promise.all(
      Array.from({ length: document.numPages }, async (_, index) => {
        const page = await document.getPage(index + 1);
        return read(page.getViewport({ scale: WORLD_UNITS_PER_POINT }));
      }),
    );
  } catch (cause) {
    throw new PdfImportError('corrupt', { cause });
  } finally {
    await document.loadingTask.destroy();
  }
}

export function readPageTransforms(
  file: Blob,
): Promise<Array<[number, number, number, number, number, number]>> {
  return readPages(file, ({ transform }) => {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform as number[];
    return [a, b, c, d, e, f];
  });
}

async function open(file: Blob): Promise<PDFDocumentProxy> {
  try {
    return await openPdf(file);
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : '';
    if (name === 'PasswordException') throw new PdfImportError('password-protected', { cause });
    if (name === 'InvalidPDFException') throw new PdfImportError('corrupt', { cause });
    throw new PdfImportError('unavailable', { cause });
  }
}
