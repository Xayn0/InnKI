/**
 * Public API of the PDF feature. See ARCHITECTURE.md §3.6.
 *
 * CONTRACT STUB: replaced by the PDF owner.
 */
import type { Rect, SceneData } from '@/features/canvas/model/types';
import type { AssetStore } from '@/services/persistence/types';

export interface ImportedPdf {
  assetId: string;
  /** File name without extension. */
  title: string;
  pageCount: number;
  /** A scene with one locked `pdf-page` element per page, stacked vertically. */
  scene: SceneData;
}

/** stub: stores the file in `assets` and lays its pages out as a scene. */
export async function importPdf(_file: File, _assets: AssetStore): Promise<ImportedPdf> {
  throw new Error('importPdf: not implemented yet');
}

/** stub: text of the PDF pages intersecting `worldRect`, for the AI context. */
export async function extractPdfText(_scene: SceneData, _worldRect: Rect): Promise<string> {
  return '';
}

/** stub: registers raster providers for `pdf-page` and `image` elements. Call once at startup. */
export function installRasterProviders(_getAssets: () => AssetStore): void {}
