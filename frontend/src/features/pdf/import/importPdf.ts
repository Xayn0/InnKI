/** Turns a PDF file into a new document: stores the file and lays its pages out as a scene. */
import type { SceneData, Size } from '@/features/canvas/model/types';
import type { AssetStore } from '@/services/persistence/types';
import { readPages } from '../document/readPages';
import { layoutPages } from './layoutPages';
import { PdfImportError } from './PdfImportError';

/** Some files have a few stray bytes before the header, so look for it in the first kilobyte. */
const HEADER_SEARCH_BYTES = 1024;

export interface ImportedPdf {
  assetId: string;
  /** File name without extension. */
  title: string;
  pageCount: number;
  /** A scene with one locked `pdf-page` element per page, stacked vertically. */
  scene: SceneData;
}

/**
 * Stores the file in `assets` and lays its pages out as a scene. Throws a `PdfImportError` when the
 * file cannot be used. The file is stored only after it was read successfully, so a rejected file
 * never leaves an asset behind.
 */
export async function importPdf(file: File, assets: AssetStore): Promise<ImportedPdf> {
  const pageSizes = await readPageSizes(file);
  const assetId = await assets.put(file, { contentType: 'application/pdf' });
  return {
    assetId,
    title: file.name.replace(/\.pdf$/i, '').trim() || 'Untitled PDF',
    pageCount: pageSizes.length,
    scene: layoutPages(assetId, pageSizes),
  };
}

async function readPageSizes(file: File): Promise<Size[]> {
  const header = await file.slice(0, HEADER_SEARCH_BYTES).text();
  if (!header.includes('%PDF-')) throw new PdfImportError('not-a-pdf');
  return readPages(file, ({ width, height }) => ({ width, height }));
}
