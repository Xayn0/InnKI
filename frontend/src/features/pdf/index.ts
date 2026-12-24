/**
 * Public API of the PDF feature: importing PDF files, rendering their pages (and pasted images) on
 * the canvas, and reading their text. See ARCHITECTURE.md §3.6.
 */
export { importPdf, type ImportedPdf } from './import/importPdf';
export { PdfImportError, type PdfImportErrorCode } from './import/PdfImportError';
export { installRasterProviders } from './raster/installRasterProviders';
export { readPageTransforms } from './document/readPages';
export { extractPdfText } from './text/extractPdfText';
