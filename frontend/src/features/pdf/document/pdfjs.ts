/**
 * Loads pdf.js on first use and opens documents with InnKI's settings.
 *
 * This is the only module that touches the pdf.js library at runtime; everything else imports its
 * types. The library is a dynamic import, so people who never open a PDF never download it.
 *
 * The `legacy` build is deliberate: it bundles polyfills for recent JavaScript features that the
 * Safari versions on many iPads still lack.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import rendererUrl from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

/** Runtime assets copied from pdfjs-dist, see public/pdfjs/README.md. */
function assetUrl(folder: string): string {
  return new URL(`${import.meta.env.BASE_URL}pdfjs/${folder}/`, document.baseURI).href;
}

async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  // Paints pages in a worker, so a complex page never blocks the pen. pdf.js falls back to the main
  // thread where OffscreenCanvas is unavailable.
  pdfjs.GlobalWorkerOptions.rendererSrc = rendererUrl;
  return pdfjs;
}

/**
 * Opens a PDF. Release it with `document.loadingTask.destroy()`, which also stops its workers.
 * Rejects with pdf.js exceptions such as `PasswordException` and `InvalidPDFException`.
 */
export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  const [pdfjs, data] = await Promise.all([loadPdfjs(), file.arrayBuffer()]);
  const task = pdfjs.getDocument({
    data,
    cMapUrl: assetUrl('cmaps'),
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    iccUrl: assetUrl('iccs'),
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}
