import type { AssetStore } from '@/services/persistence/types';
import { openPdf } from './pdfjs';
import { PdfDocuments } from './PdfDocuments';

let shared: PdfDocuments | null = null;

export function connectPdfDocuments(getAssets: () => AssetStore): PdfDocuments {
  shared = new PdfDocuments(async (assetId) => openPdf(await getAssets().get(assetId)));
  return shared;
}

export function getPdfDocuments(): PdfDocuments {
  if (!shared) throw new Error('Call installRasterProviders() before reading PDFs');
  return shared;
}
