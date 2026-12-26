import { sizeBlock } from '@/features/blocks';
import type { Size } from '@/features/canvas';
import type { DocumentContent, Repositories } from '@/services/persistence';
import { ONENOTE_LIMITS } from '../model/oneNoteHelpers';
import { mapPage } from '../model/mapPage';
import type { ParsedPage } from '../model/parsedSection';
import type { ImportSummary } from '../model/summary';
import { imagesOnPage, storePictures } from './storePictures';

const MIN_BLOCK_HEIGHT = 40;

export interface PageToImport {
  page: ParsedPage;

  images: readonly ArrayBuffer[];
  folderId: string;
  title: string;
}

export async function importPage(
  { page, images, folderId, title }: PageToImport,
  { workspace, assets }: Repositories,
  summary: ImportSummary,
): Promise<void> {
  const pageImages = imagesOnPage(page);
  const pictures = await storePictures(pageImages, images, assets);
  const discardPictures = () =>
    Promise.allSettled([...pictures.values()].map(({ assetId }) => assets.delete(assetId)));

  summary.skippedAudio += page.skipped.audio;
  summary.skippedVideo += page.skipped.video;
  summary.skippedAttachments += page.skipped.attachments;
  summary.skippedImages += page.skipped.images + pageImages.length - pictures.size;
  summary.skippedOther += page.skipped.other;

  try {
    const { scene, isTruncated } = await mapPage(page, pictures, measureMarkdown);
    if (isTruncated || page.truncated_strokes) summary.truncatedStrokesPages += 1;

    const content: DocumentContent = { scene, camera: null, thread: [] };
    if (new Blob([JSON.stringify(content)]).size > ONENOTE_LIMITS.maxDraftContentBytes) {
      summary.skippedTooLargePages += 1;
      await discardPictures();
      return;
    }
    const { id } = await workspace.createDocument({ kind: 'draft', title, folderId, content });
    summary.importedPages += 1;
    summary.firstDocumentId ??= id;
  } catch (error) {
    console.error('A page from OneNote could not be stored', error);
    summary.unsavedPages += 1;
    await discardPictures();
  }
}

async function measureMarkdown(markdown: string, width: number): Promise<Size> {
  const hint = width <= 360 ? 'narrow' : width <= 520 ? 'medium' : 'wide';
  const measured = await sizeBlock({ kind: 'markdown', markdown }, hint);
  return {
    width: Math.max(width, measured.width),
    height: Math.max(MIN_BLOCK_HEIGHT, measured.height),
  };
}
