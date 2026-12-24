/**
 * Orchestrates importing a OneNote `.one`, `.onepkg`, or OneNote Web `.zip` file into InnKI's
 * active repositories (IndexedDB for guests, Supabase for signed-in users).
 *
 * Sections become folders, pages become drafts with their titles in the original order, images go
 * through `AssetStore`, and everything that cannot be imported is tallied for the final summary.
 */
import { sizeBlock } from '@/features/blocks';
import type { SceneData, Size } from '@/features/canvas/model/types';
import type { AssetStore, DocumentContent, Repositories } from '@/services/persistence';
import { isDirectOneNoteFile, isZipFile, ONENOTE_LIMITS } from '../model/limits';
import { mapPageToScene, type ResolvedImageAsset } from '../model/mapPage';
import {
  emptySummary,
  type ImportProgress,
  type ImportSummary,
  type ParsedPage,
  type ParsedSection,
} from '../model/types';
import type { SourceKind, WorkerSectionPayload } from '../worker/protocol';
import { runOneNoteWorker } from '../worker/workerClient';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

export interface ImportOneNoteOptions {
  /** Destination folder in the explorer (null = top level). */
  parentFolderId?: string | null;
  onProgress?: (progress: ImportProgress) => void;
  signal?: AbortSignal;
}

export class OneNoteImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OneNoteImportError';
  }
}

/**
 * Imports one `.one`, `.onepkg`, or OneNote `.zip` file into `repositories`.
 * Throws `OneNoteImportError` only when the file cannot be read at all; partial failures (broken
 * or password-protected sections, oversized pages, unsupported media) are reported in the summary.
 */
export async function importOneNoteFile(
  file: File,
  repositories: Repositories,
  options: ImportOneNoteOptions = {},
): Promise<ImportSummary> {
  const kind = detectSourceKind(file);
  if (!kind) {
    throw new OneNoteImportError(
      'Unsupported file type. Export a .one section, .onepkg notebook, or OneNote web .zip file.',
    );
  }
  if (file.size === 0) {
    throw new OneNoteImportError('This file is empty.');
  }
  if (file.size > ONENOTE_LIMITS.maxFileBytes) {
    throw new OneNoteImportError(
      'This file is larger than 150 MB. Export one section (.one) at a time instead.',
    );
  }

  const summary = emptySummary();
  const signal = options.signal ?? new AbortController().signal;
  const report = (progress: ImportProgress) => options.onProgress?.(progress);
  const parentFolderId = options.parentFolderId ?? null;
  const { workspace, assets } = repositories;

  const existingFolders = await workspace.listFolders();
  const folderNamesByParent = new Map<string | null, Set<string>>();
  for (const folder of existingFolders) {
    let set = folderNamesByParent.get(folder.parentId);
    if (!set) {
      set = new Set();
      folderNamesByParent.set(folder.parentId, set);
    }
    set.add(folder.name);
  }

  const createUniqueFolder = async (rawName: string, parent: string | null): Promise<string> => {
    const base = rawName.trim() || 'OneNote';
    let taken = folderNamesByParent.get(parent);
    if (!taken) {
      taken = new Set();
      folderNamesByParent.set(parent, taken);
    }
    const name = uniqueTitle(base, taken);
    taken.add(name);
    const created = await workspace.createFolder({ name, parentId: parent });
    summary.createdFolders += 1;
    if (summary.rootFolderId === null) summary.rootFolderId = created.id;
    if (summary.expandedFolderIds.length < 5) summary.expandedFolderIds.push(created.id);
    return created.id;
  };

  let notebookFolderId: string | null = null;
  let totalSections = 1;
  const groupFolderCache = new Map<string, string>();
  const docTitlesByFolder = new Map<string, Set<string>>();

  const ensureNotebookFolder = async (): Promise<string | null> => {
    if (kind === 'one' || totalSections <= 1) return parentFolderId;
    if (notebookFolderId === null) {
      const nbName = file.name.replace(/\.(onepkg|zip|one)$/i, '').trim() || 'OneNote import';
      notebookFolderId = await createUniqueFolder(nbName, parentFolderId);
    }
    return notebookFolderId;
  };

  const ensureGroupPath = async (groups: string[]): Promise<string | null> => {
    let current = await ensureNotebookFolder();
    let key = '';
    for (const groupName of groups) {
      key = key ? `${key}/${groupName}` : groupName;
      const cached = groupFolderCache.get(key);
      if (cached) {
        current = cached;
      } else {
        const created = await createUniqueFolder(groupName, current);
        groupFolderCache.set(key, created);
        current = created;
      }
    }
    return current;
  };

  const handleSection = async (payload: WorkerSectionPayload): Promise<void> => {
    const { section, images, groups, index, total } = payload;
    summary.skippedDamagedPages += section.skipped_pages;

    if (section.pages.length === 0) return;
    if (summary.importedPages >= ONENOTE_LIMITS.maxPagesTotal) {
      summary.truncatedPages += section.pages.length;
      return;
    }

    const groupParent = await ensureGroupPath(groups);
    const sectionFolderId = await createUniqueFolder(
      section.name || `Section ${index + 1}`,
      groupParent,
    );
    const titlesInFolder = new Set<string>();
    docTitlesByFolder.set(sectionFolderId, titlesInFolder);

    for (let pageIdx = 0; pageIdx < section.pages.length; pageIdx += 1) {
      if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
      if (summary.importedPages >= ONENOTE_LIMITS.maxPagesTotal) {
        summary.truncatedPages += section.pages.length - pageIdx;
        break;
      }

      const page = section.pages[pageIdx]!;
      report({
        phase: 'saving',
        message: `Importing “${page.title}” (${summary.importedPages + 1})…`,
        done: index,
        total,
      });

      await importSinglePage(
        page,
        images,
        sectionFolderId,
        titlesInFolder,
        workspace,
        assets,
        summary,
      );
    }
  };

  try {
    await runOneNoteWorker(file, kind, {
      signal,
      onProgress: (phase, message, done, total) => report({ phase, message, done, total }),
      onPlan: (sections, truncated) => {
        totalSections = sections;
        summary.truncatedSections += truncated;
      },
      onSection: handleSection,
      onSectionError: (err) => {
        if (err.reason === 'encrypted') summary.skippedEncryptedSections += 1;
        else summary.skippedDamagedSections += 1;
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      summary.cancelled = true;
      return summary;
    }
    if (summary.importedPages > 0) {
      summary.skippedDamagedSections += 1;
      return summary;
    }
    throw new OneNoteImportError(
      error instanceof Error ? error.message : 'Could not read this OneNote file.',
      { cause: error },
    );
  }

  return summary;
}

async function importSinglePage(
  page: ParsedPage,
  sectionImages: readonly ArrayBuffer[],
  folderId: string,
  titlesInFolder: Set<string>,
  workspace: Repositories['workspace'],
  assets: AssetStore,
  summary: ImportSummary,
): Promise<void> {
  summary.skippedAudio += page.skipped.audio;
  summary.skippedVideo += page.skipped.video;
  summary.skippedAttachments += page.skipped.attachments;
  summary.skippedImages += page.skipped.images;
  summary.skippedOther += page.skipped.other;
  if (page.truncated_strokes) summary.truncatedStrokesPages += 1;

  // Upload images referenced by this page through AssetStore.
  const uploadedAssetIds: string[] = [];
  const resolvedImages = new Map<number, ResolvedImageAsset>();
  const referencedIndices = collectPageImageIndices(page);

  for (const [imageIndex, extension] of referencedIndices) {
    const buffer = sectionImages[imageIndex];
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > ONENOTE_LIMITS.maxImageBytes) {
      summary.skippedImages += 1;
      continue;
    }
    const contentType = MIME_BY_EXT[extension.toLowerCase()];
    if (!contentType) {
      summary.skippedImages += 1;
      continue;
    }
    const blob = new Blob([buffer], { type: contentType });
    const naturalSize = await probeImageSize(blob);
    if (!naturalSize) {
      summary.skippedImages += 1;
      continue;
    }
    try {
      const assetId = await assets.put(blob, { contentType });
      uploadedAssetIds.push(assetId);
      resolvedImages.set(imageIndex, { assetId, naturalSize });
    } catch {
      summary.skippedImages += 1;
    }
  }

  const { scene, truncatedElements } = mapPageToScene(page, resolvedImages);
  if (truncatedElements && !page.truncated_strokes) {
    summary.truncatedStrokesPages += 1;
  }

  // Refine Markdown block heights using InnKI's offscreen measurer so tables never clip.
  const measuredScene = await refineBlockSizes(scene);
  const content: DocumentContent = { scene: measuredScene, camera: null, thread: [] };
  const serializedBytes = new TextEncoder().encode(JSON.stringify(content)).byteLength;

  if (serializedBytes > ONENOTE_LIMITS.maxDraftContentBytes) {
    await cleanupAssets(assets, uploadedAssetIds);
    summary.skippedTooLargePages += 1;
    return;
  }

  const title = uniqueTitle(page.title.trim() || 'Untitled page', titlesInFolder);
  titlesInFolder.add(title);

  try {
    const created = await workspace.createDocument({
      kind: 'draft',
      title,
      folderId,
      content,
    });
    summary.importedPages += 1;
    if (summary.firstDocumentId === null) summary.firstDocumentId = created.id;
  } catch {
    await cleanupAssets(assets, uploadedAssetIds);
    summary.skippedDamagedPages += 1;
  }
}

async function refineBlockSizes(scene: SceneData): Promise<SceneData> {
  const blocks = Object.values(scene.elements).filter((el) => el.type === 'block');
  if (blocks.length === 0) return scene;

  const updated = { ...scene.elements };
  for (const block of blocks) {
    if (block.type !== 'block') continue;
    try {
      const hint = block.width <= 360 ? 'narrow' : block.width <= 520 ? 'medium' : 'wide';
      const measured = await sizeBlock(block.data, hint);
      updated[block.id] = {
        ...block,
        width: Math.max(block.width, Math.round(measured.width)),
        height: Math.max(40, Math.round(measured.height)),
      };
    } catch {
      // Keep the heuristic size if offscreen measurement is unavailable (e.g. unit tests).
    }
  }
  return { ...scene, elements: updated };
}

function collectPageImageIndices(page: ParsedPage): Map<number, string> {
  const map = new Map<number, string>();
  for (const img of page.images) map.set(img.image_index, img.extension);
  for (const outline of page.outlines) {
    for (const block of outline.blocks) {
      if (block.kind === 'image') map.set(block.image.image_index, block.image.extension);
    }
  }
  return map;
}

async function probeImageSize(blob: Blob): Promise<Size | null> {
  if (typeof createImageBitmap !== 'function') return { width: 360, height: 240 };
  try {
    const bmp = await createImageBitmap(blob);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size.width > 0 && size.height > 0 ? size : null;
  } catch {
    return null;
  }
}

async function cleanupAssets(assets: AssetStore, ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map((id) => assets.delete(id).catch(() => {})));
}

function detectSourceKind(file: File): SourceKind | null {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.one')) return 'one';
  if (lower.endsWith('.onepkg')) return 'onepkg';
  if (isZipFile(file)) return 'zip';
  if (isDirectOneNoteFile(file)) return 'one';
  return null;
}

function uniqueTitle(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export type { ParsedSection };
