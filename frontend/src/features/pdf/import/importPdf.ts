import { nanoid } from 'nanoid';
import {
  createEmptyScene,
  type PdfPageElement,
  type SceneData,
  type Size,
} from '@/features/canvas/model/types';
import type { AssetStore } from '@/services/persistence/types';
import { readPages } from '../document/readPages';

export type PdfImportErrorCode = 'not-a-pdf' | 'password-protected' | 'corrupt' | 'unavailable';

const ERROR_MESSAGES: Record<PdfImportErrorCode, string> = {
  'not-a-pdf': 'This file is not a PDF.',
  'password-protected':
    'This PDF is password-protected. Save a copy without the password and import that one.',
  corrupt: 'This PDF is damaged and cannot be opened.',
  unavailable: 'The PDF reader could not be loaded. Check your connection and try again.',
};

export class PdfImportError extends Error {
  readonly code: PdfImportErrorCode;

  constructor(code: PdfImportErrorCode, options?: ErrorOptions) {
    super(ERROR_MESSAGES[code], options);
    this.name = 'PdfImportError';
    this.code = code;
  }
}

export const PAGE_GAP = 32;

export function layoutPages(assetId: string, pageSizes: Size[], createdAt = Date.now()): SceneData {
  const columnWidth = Math.max(0, ...pageSizes.map((size) => size.width));
  let y = 0;
  const pages = pageSizes.map((size, index): PdfPageElement => {
    const page: PdfPageElement = {
      id: nanoid(),
      type: 'pdf-page',
      author: 'user',
      createdAt,
      locked: true,
      x: (columnWidth - size.width) / 2,
      y,
      ...size,
      assetId,
      pageNumber: index + 1,
    };
    y += size.height + PAGE_GAP;
    return page;
  });
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(pages.map((page) => [page.id, page])),
    order: pages.map((page) => page.id),
  };
}

const HEADER_SEARCH_BYTES = 1024;

export interface ImportedPdf {
  assetId: string;
  title: string;
  pageCount: number;
  scene: SceneData;
}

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
