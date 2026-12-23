/**
 * Writes an InnKI archive (ZIP): either a full account download ("Download my data") or a shared
 * `.innki` file for chosen documents and folders. Both use the exact same format, see format.ts.
 */
import { readScene } from '@/features/canvas';
import {
  collectSceneAssetIds,
  parentsFirst,
  referencedAssetIds,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';
import { assertNever } from '@/shared/lib/assert';
import { documentMarkdown, type PictureLink } from './documentMarkdown';
import { documentPage } from './documentPage';
import {
  APP_VERSION,
  ARCHIVE_MIME_TYPE,
  contentPath,
  FORMAT_VERSION,
  LIBRARY_PATH,
  PathNames,
  type ArchivedFile,
  type ArchivedLibrary,
} from './format';
import { planDocumentPictures, type PicturePart } from './planPictures';
import { renderAnnotatedPages } from './renderAnnotatedPages';
import { renderDocumentPictures, type RenderedPart } from './renderPictures';
import { sanitizeContent, selectForArchive, type ArchiveSelection } from './selectItems';
import { ZipBuilder } from './ZipBuilder';

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

/** Discriminated mode: shared `.innki` files cannot carry account data by construction. */
export type WriteArchiveMode =
  { kind: 'backup'; account: object | null } | { kind: 'share'; selection: ArchiveSelection };

export interface WriteArchiveOptions {
  /** Override export timestamp for deterministic tests. */
  exportedAt?: string;
  /** Override picture renderer for tests that run without a 2D canvas. */
  renderPictures?: (
    scene: ReturnType<typeof readScene>,
    parts: readonly PicturePart[],
  ) => Promise<RenderedPart[]>;
  onProgress?: (done: number, total: number) => void;
}

export interface WrittenArchive {
  file: Blob;
  /** Titles of documents that are missing, completely or with one of their files. */
  incomplete: string[];
}

/** Rejects when not even the list of documents can be read. */
export async function writeArchive(
  { workspace, assets }: Repositories,
  mode: WriteArchiveMode,
  options: WriteArchiveOptions = {},
): Promise<WrittenArchive> {
  const {
    exportedAt = new Date().toISOString(),
    renderPictures = renderDocumentPictures,
    onProgress = () => {},
  } = options;
  const isShare = mode.kind === 'share';

  const [allFolders, allDocuments] = await Promise.all([
    workspace.listFolders(),
    workspace.listDocuments(),
  ]);
  const selected = selectForArchive(allFolders, allDocuments, isShare ? mode.selection : undefined);

  const idMap = createIdMapper(isShare);
  const archivedFolders = selected.folders.map((folder) => ({
    ...folder,
    id: idMap.folder(folder.id),
    parentId: folder.parentId === null ? null : idMap.folder(folder.parentId),
  }));

  const zip = new ZipBuilder();
  const names = new PathNames();
  const directories = folderDirectories(archivedFolders, names);
  const archivedDocuments: DocumentMeta[] = [];
  const files = new Map<string, ArchivedFile>();
  const loadedOriginalAssets = new Set<string>();
  const incomplete: string[] = [];

  const reportIncomplete = ({ title }: DocumentMeta, error: unknown) => {
    console.error('A document is not complete in the archive', error);
    if (!incomplete.includes(title)) incomplete.push(title);
  };

  /** A file that several documents show is stored once, under its exported id. */
  const addFile = async (originalId: string, name: string) => {
    const exportedId = idMap.asset(originalId);
    if (files.has(exportedId)) return;
    const file = await assets.get(originalId);
    const path = names.reserve('files/', name, EXTENSIONS[file.type] ?? '');
    await zip.addFile(path, file);
    files.set(exportedId, { id: exportedId, path, contentType: file.type });
    loadedOriginalAssets.add(originalId);
  };

  const addDocument = async (originalDocument: DocumentMeta) => {
    const rawContent = await workspace.loadContent(originalDocument.id);
    const originalScene = readScene(rawContent.scene);
    const originalAssetIds = referencedAssetIds({
      assetId: originalDocument.assetId,
      sceneAssetIds: collectSceneAssetIds(originalScene),
    });

    for (const fileId of originalAssetIds) {
      // Without one of its files, the rest of the document is still worth having.
      await addFile(fileId, originalDocument.title).catch((error: unknown) =>
        reportIncomplete(originalDocument, error),
      );
    }

    const exportedDoc: DocumentMeta = {
      ...originalDocument,
      id: idMap.document(originalDocument.id),
      folderId: originalDocument.folderId === null ? null : idMap.folder(originalDocument.folderId),
      ...(originalDocument.assetId !== undefined
        ? { assetId: idMap.asset(originalDocument.assetId) }
        : {}),
    };
    const cleanContent = sanitizeContent(rawContent, isShare ? idMap.asset : undefined);
    zip.addText(contentPath(exportedDoc.id), JSON.stringify(cleanContent));
    archivedDocuments.push(exportedDoc);

    const directory =
      directories.get(exportedDoc.folderId) ?? directories.get(null) ?? 'documents/';
    const depth = directory.split('/').length - 1;
    const stem = names.reserveStem(directory, exportedDoc.title);
    const hasOriginalFile = (fileId: string) => loadedOriginalAssets.has(fileId);
    const fileAddress = (exportedFileId: string) =>
      relativeAddress(depth, files.get(exportedFileId));

    const planned = planDocumentPictures(originalDocument.kind, originalScene, hasOriginalFile);
    const renderedPictures = await renderPictures(originalScene, planned);
    const pictureLinks = addPictures(zip, stem, directory, renderedPictures);

    const markdownPath = `${stem}.md`;
    const htmlPath = `${stem}.html`;
    const markdown = documentMarkdown(exportedDoc, cleanContent, cleanContent.scene, {
      appVersion: APP_VERSION,
      exportedAt,
      fileAddress,
      pictures: pictureLinks,
    });
    zip.addText(markdownPath, markdown);

    const page = documentPage(exportedDoc, cleanContent, cleanContent.scene, {
      fileAddress,
      pageImages: await renderAnnotatedPages(originalScene, hasOriginalFile),
      markdownPath: siblingAddress(directory, markdownPath),
      pictures: pictureLinks,
      appVersion: APP_VERSION,
      exportedAt,
    });
    zip.addText(htmlPath, page);
  };

  for (const [index, document] of selected.documents.entries()) {
    onProgress(index, selected.documents.length);
    try {
      await addDocument(document);
    } catch (error) {
      reportIncomplete(document, error);
    }
  }

  const library: ArchivedLibrary = {
    format: 'innki',
    version: FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt,
    folders: archivedFolders,
    documents: archivedDocuments,
    files: [...files.values()],
  };
  zip.addText('README.txt', buildReadme(mode, exportedAt));
  zip.addText(LIBRARY_PATH, JSON.stringify(library, null, 2));
  if (mode.kind === 'backup' && mode.account) {
    zip.addText('account.json', JSON.stringify(mode.account, null, 2));
  }
  return {
    file: zip.finish(isShare ? ARCHIVE_MIME_TYPE : 'application/zip'),
    incomplete,
  };
}

function addPictures(
  zip: ZipBuilder,
  stem: string,
  directory: string,
  parts: readonly RenderedPart[],
): PictureLink[] {
  return parts.map((part, index) => {
    const suffix = parts.length === 1 ? '' : ` - part ${index + 1}`;
    const normalPath = `${stem}${suffix}.png`;
    zip.addBytes(normalPath, part.normal);

    let aiPath: string | undefined;
    if (part.ai) {
      const fullAiPath = `${stem}${suffix} - ai.png`;
      zip.addBytes(fullAiPath, part.ai);
      aiPath = siblingAddress(directory, fullAiPath);
    }
    return {
      path: siblingAddress(directory, normalPath),
      aiPath,
      bounds: part.bounds,
    };
  });
}

function buildReadme(mode: WriteArchiveMode, exportedAt: string): string {
  const date = exportedAt.slice(0, 10);
  switch (mode.kind) {
    case 'share':
      return `Shared from InnKI ${APP_VERSION} on ${date} (https://xayn0.github.io/InnKI/).

This file is a ZIP archive. It holds only the shared documents and never any account data.

documents   Per document: a web page (.html), plain Markdown (.md) with regions and
            conversations for people and AI agents, and PNG pictures (with " - ai.png"
            highlighting AI-generated content when present).
files       Original PDFs and pasted pictures.
innki       The same documents in InnKI's own format. Drop this file anywhere on InnKI
            or choose "Open file" in the sidebar to open it.
`;
    case 'backup':
      return `This is everything you have in InnKI ${APP_VERSION}, downloaded on ${date} (https://xayn0.github.io/InnKI/).

documents   Per document: a web page (.html), plain Markdown (.md) with regions and
            conversations, and PNG pictures (with " - ai.png" highlighting AI content).
files       Your PDFs and pictures.
innki       The same documents in the format of the app. Drop this file on InnKI, choose
            "Open file" in the sidebar, or go to Settings > Account > "Open a download".
account     Your account as InnKI knows it, if you have one.
`;
    default:
      return assertNever(mode);
  }
}

/** Replaces internal database ids with fresh random UUIDs when `stripIds` is true. */
function createIdMapper(stripIds: boolean) {
  const map = () => {
    const known = new Map<string, string>();
    return (id: string): string => {
      if (!stripIds) return id;
      const existing = known.get(id);
      if (existing) return existing;
      const fresh = crypto.randomUUID();
      known.set(id, fresh);
      return fresh;
    };
  };
  return { folder: map(), document: map(), asset: map() };
}

/** Where the exported files of each folder go. Null is the top level. */
function folderDirectories(folders: FolderRecord[], names: PathNames): Map<string | null, string> {
  const directories = new Map<string | null, string>([[null, 'documents/']]);
  for (const { id, name, parentId } of parentsFirst(folders)) {
    const parent = directories.get(parentId) ?? 'documents/';
    directories.set(id, `${names.reserve(parent, name)}/`);
  }
  return directories;
}

function relativeAddress(depth: number, file: ArchivedFile | undefined): string | null {
  if (!file) return null;
  return '../'.repeat(depth) + file.path.split('/').map(encodeURIComponent).join('/');
}

function siblingAddress(directory: string, fullPath: string): string {
  const name = fullPath.startsWith(directory) ? fullPath.slice(directory.length) : fullPath;
  return name.split('/').map(encodeURIComponent).join('/');
}
