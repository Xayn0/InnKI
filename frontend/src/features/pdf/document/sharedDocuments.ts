/**
 * The app-wide `PdfDocuments`, shared by page rendering and text extraction so that both use the
 * same open files. It is connected to the asset store once, by `installRasterProviders`.
 */
import type { AssetStore } from '@/services/persistence/types';
import { openPdf } from './pdfjs';
import { PdfDocuments } from './PdfDocuments';

let shared: PdfDocuments | null = null;

/** `getAssets` is called for every load, because the active store changes on sign-in. */
export function connectPdfDocuments(getAssets: () => AssetStore): PdfDocuments {
  shared = new PdfDocuments(async (assetId) => openPdf(await getAssets().get(assetId)));
  return shared;
}

export function getPdfDocuments(): PdfDocuments {
  if (!shared) throw new Error('Call installRasterProviders() before reading PDFs');
  return shared;
}
