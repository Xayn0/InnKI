/** Collects everything a user has in InnKI in one ZIP file, see format.ts. */
import { readScene } from '@/features/canvas';
import {
  collectSceneAssetIds,
  parentsFirst,
  referencedAssetIds,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';
import { documentPage } from './documentPage';
import {
  contentPath,
  FORMAT_VERSION,
  LIBRARY_PATH,
  PathNames,
  type ArchivedFile,
  type ArchivedLibrary,
} from './format';
import { renderAnnotatedPages } from './renderAnnotatedPages';
import { ZipBuilder } from './ZipBuilder';

const README = `This is everything you have in InnKI (https://xayn0.github.io/InnKI/).

documents   One page per document, in your folders. They open in any browser.
files       Your PDFs and pictures.
innki       The same documents in the format of the app. To open them again, go to the
            settings of InnKI, then "Account" and "Open a download".
account     Your account as InnKI knows it, if you have one.
`;

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export interface WrittenArchive {
  file: Blob;
  /** Titles of documents that are missing, completely or with one of their files. */
  incomplete: string[];
}

/** Rejects when not even the list of documents can be read. */
export async function writeArchive(
  { workspace, assets }: Repositories,
  account: object | null,
  onProgress: (done: number, total: number) => void,
): Promise<WrittenArchive> {
  const folders = await workspace.listFolders();
  const documents = await workspace.listDocuments();
  const zip = new ZipBuilder();
  const names = new PathNames();
  const directories = folderDirectories(folders, names);
  const archived: DocumentMeta[] = [];
  const files = new Map<string, ArchivedFile>();
  const incomplete: string[] = [];

  const reportIncomplete = ({ title }: DocumentMeta, error: unknown) => {
    console.error('A document is not complete in the download', error);
    if (!incomplete.includes(title)) incomplete.push(title);
  };

  /** A file that several documents show is stored once. */
  const addFile = async (id: string, name: string) => {
    if (files.has(id)) return;
    const file = await assets.get(id);
    const path = names.reserve('files/', name, EXTENSIONS[file.type]);
    await zip.addFile(path, file);
    files.set(id, { id, path, contentType: file.type });
  };

  const addDocument = async (document: DocumentMeta) => {
    const { id, title, folderId, assetId } = document;
    const content = await workspace.loadContent(id);
    zip.addText(contentPath(id), JSON.stringify(content));
    archived.push(document);

    const sceneAssetIds = collectSceneAssetIds(content.scene);
    for (const fileId of referencedAssetIds({ assetId, sceneAssetIds })) {
      // Without one of its files, the rest of the document is still worth having.
      await addFile(fileId, title).catch((error: unknown) => reportIncomplete(document, error));
    }
    const directory = directories.get(folderId) ?? directories.get(null) ?? '';
    const depth = directory.split('/').length - 1;
    const scene = readScene(content.scene);
    const page = documentPage(document, content, scene, {
      fileAddress: (fileId) => relativeAddress(depth, files.get(fileId)),
      pageImages: await renderAnnotatedPages(scene, (fileId) => files.has(fileId)),
    });
    zip.addText(names.reserve(directory, title, '.html'), page);
  };

  for (const [index, document] of documents.entries()) {
    onProgress(index, documents.length);
    try {
      await addDocument(document);
    } catch (error) {
      reportIncomplete(document, error);
    }
  }

  const library: ArchivedLibrary = {
    format: 'innki',
    version: FORMAT_VERSION,
    folders,
    documents: archived,
    files: [...files.values()],
  };
  zip.addText('README.txt', README);
  zip.addText(LIBRARY_PATH, JSON.stringify(library, null, 2));
  if (account) zip.addText('account.json', JSON.stringify(account, null, 2));
  return { file: zip.finish(), incomplete };
}

/** Where the pages of each folder go. Null is the top level. */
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
