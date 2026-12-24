/**
 * Puts an archive together, document by document: each in the format of the app, together with its files
 * and copies that people can read. A document that cannot be read does not stop the others.
 */
import { env } from '@/config/env';
import {
  collectSceneAssetIds,
  parentsFirst,
  referencedAssetIds,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';
import { readContent, replaceFileIds } from './documentContent';
import {
  contentPath,
  FORMAT_VERSION,
  LIBRARY_PATH,
  PathNames,
  type ArchivedLibrary,
} from './format';
import { OriginalFiles } from './OriginalFiles';
import { writeReadableCopies } from './writeReadableCopies';
import { ZipBuilder } from './ZipBuilder';

const TOP_DIRECTORY = 'documents/';

export class ArchiveWriter {
  /** Titles of documents that are missing, completely or with one of their files. */
  readonly incomplete = new Set<string>();
  private readonly workspace: Repositories['workspace'];
  private readonly folders: FolderRecord[];
  private readonly toArchivedId: (id: string) => string;
  private readonly documents: DocumentMeta[] = [];
  private readonly exportedAt = new Date().toISOString();
  private readonly zip = new ZipBuilder();
  private readonly names = new PathNames();
  private readonly files: OriginalFiles;
  /** Where the readable copies of the documents in each folder go. */
  private readonly directories: ReadonlyMap<string, string>;

  /** `toArchivedId` returns the id that a folder, document or file has in the archive. */
  constructor(
    { workspace, assets }: Repositories,
    folders: FolderRecord[],
    toArchivedId: (id: string) => string,
  ) {
    this.workspace = workspace;
    this.folders = folders;
    this.toArchivedId = toArchivedId;
    this.files = new OriginalFiles(assets, this.zip, this.names, toArchivedId);
    this.directories = reserveDirectories(folders, this.names);
  }

  async addDocument(document: DocumentMeta): Promise<void> {
    try {
      const content = readContent(await this.workspace.loadContent(document.id));
      const sceneAssetIds = collectSceneAssetIds(content.scene);
      for (const fileId of referencedAssetIds({ assetId: document.assetId, sceneAssetIds })) {
        // Without one of its files, the rest of the document is still worth having.
        await this.files
          .add(fileId, document.title)
          .catch((error: unknown) => this.reportIncomplete(document, error));
      }

      const archived = this.withArchivedIds(document);
      const archivedContent = replaceFileIds(content, this.toArchivedId);
      this.addText(contentPath(archived.id), JSON.stringify(archivedContent));
      this.documents.push(archived);
      const { zip, names, files, exportedAt } = this;
      const parts = { zip, names, files, exportedAt };
      await writeReadableCopies(document, content, this.directoryOf(document.folderId), parts);
    } catch (error) {
      this.reportIncomplete(document, error);
    }
  }

  addText(path: string, text: string): void {
    this.zip.addText(path, text);
  }

  finish(readme: (exportedAt: string) => string, mimeType: string): Blob {
    const library: ArchivedLibrary = {
      format: 'innki',
      version: FORMAT_VERSION,
      appVersion: env.appVersion,
      exportedAt: this.exportedAt,
      folders: this.folders.map((folder) => ({
        ...folder,
        id: this.toArchivedId(folder.id),
        parentId: folder.parentId && this.toArchivedId(folder.parentId),
      })),
      documents: this.documents,
      files: this.files.list(),
    };
    this.addText(LIBRARY_PATH, JSON.stringify(library, null, 2));
    this.addText('README.txt', readme(this.exportedAt));
    return this.zip.finish(mimeType);
  }

  private withArchivedIds(document: DocumentMeta): DocumentMeta {
    const { id, folderId, assetId } = document;
    return {
      ...document,
      id: this.toArchivedId(id),
      folderId: folderId && this.toArchivedId(folderId),
      assetId: assetId && this.toArchivedId(assetId),
    };
  }

  private directoryOf(folderId: string | null): string {
    return (folderId && this.directories.get(folderId)) || TOP_DIRECTORY;
  }

  private reportIncomplete({ title }: DocumentMeta, error: unknown): void {
    console.error('A document is not complete in the archive', error);
    this.incomplete.add(title);
  }
}

function reserveDirectories(folders: FolderRecord[], names: PathNames): Map<string, string> {
  const directories = new Map<string, string>();
  for (const { id, name, parentId } of parentsFirst(folders)) {
    const parent = (parentId && directories.get(parentId)) || TOP_DIRECTORY;
    directories.set(id, `${names.reserve(parent, name)}/`);
  }
  return directories;
}
