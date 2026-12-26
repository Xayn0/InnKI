import { PersistenceError } from './errors';
import { referencedAssetIds, collectSceneAssetIds } from './lib/assetReferences';
import { deepEqual } from './lib/deepEqual';
import { parentsFirst } from './lib/folderTree';
import type { LocalRepositories } from './local/createLocalRepositories';
import type { AssetStore, DocumentContent, DocumentMeta, Repositories } from './types';

export interface ImportResult {
  imported: number;

  failed: Array<{ title: string; error: unknown }>;
}

export async function importLocalDocuments(
  local: LocalRepositories,
  cloud: Repositories,
  documentIds: readonly string[],
  onProgress: (done: number, total: number) => void = () => {},
): Promise<ImportResult> {
  const folderIds = await copyFolders(local, cloud);
  const documents = (await local.workspace.listDocuments()).filter(({ id }) =>
    documentIds.includes(id),
  );
  const cloudIds = new Set((await cloud.workspace.listDocuments()).map((document) => document.id));

  const result: ImportResult = { imported: 0, failed: [] };

  documents.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  for (const [index, document] of documents.entries()) {
    onProgress(index, documents.length);
    try {
      await moveDocument(document, local, cloud, cloudIds);
      result.imported += 1;
    } catch (error) {
      result.failed.push({ title: document.title, error });
    }
  }
  onProgress(documents.length, documents.length);

  await local.workspace.deleteEmptyFolders(folderIds);

  await moveStudySessions(local, cloud).catch((error: unknown) => {
    console.warn('The study sessions could not be moved', error);
  });
  await moveStudyBreaks(local, cloud).catch((error: unknown) => {
    console.warn('The study breaks could not be moved', error);
  });
  return result;
}

async function moveStudySessions(local: LocalRepositories, cloud: Repositories): Promise<void> {
  for (const session of await local.study.listSessions()) {
    await cloud.study.addSession(session);
    await local.study.deleteSession(session.id);
  }
}

async function moveStudyBreaks(local: LocalRepositories, cloud: Repositories): Promise<void> {
  for (const studyBreak of await local.study.listBreaks()) {
    await cloud.study.addBreak(studyBreak);
    await local.study.deleteBreak(studyBreak.id);
  }
}

async function copyFolders(local: LocalRepositories, cloud: Repositories): Promise<string[]> {
  const folders = parentsFirst(await local.workspace.listFolders());
  const cloudIds = new Set((await cloud.workspace.listFolders()).map((folder) => folder.id));
  for (const { id, name, parentId } of folders) {
    if (!cloudIds.has(id)) await cloud.workspace.createFolder({ id, name, parentId });
  }
  return folders.map((folder) => folder.id);
}

async function moveDocument(
  document: DocumentMeta,
  local: LocalRepositories,
  cloud: Repositories,
  cloudIds: Set<string>,
): Promise<void> {
  const content = await local.workspace.loadContent(document.id);

  if (!cloudIds.has(document.id)) {
    await uploadDocument(document, content, local.assets, cloud);
  } else if (!deepEqual(content, await cloud.workspace.loadContent(document.id))) {
    document = await local.workspace.separateDocument(
      document.id,
      `${document.title} (from this device)`,
    );
    await uploadDocument(document, content, local.assets, cloud);
  }

  const deleted = await local.workspace.deleteDocumentIfUnchanged(document.id, document.updatedAt);
  if (!deleted) throw new Error('The document was edited while it was being imported.');
  await local.history.deleteDocumentVersions(document.id).catch(() => {});
}

async function uploadDocument(
  document: DocumentMeta,
  content: DocumentContent,
  localAssets: AssetStore,
  cloud: Repositories,
): Promise<void> {
  const assetIds = referencedAssetIds({
    assetId: document.assetId,
    sceneAssetIds: collectSceneAssetIds(content.scene),
  });
  for (const id of assetIds) {
    const file = await localAssets.get(id).catch(nullIfMissing);
    if (file) await cloud.assets.put(file, { id, contentType: file.type });
  }

  const { id, kind, title, folderId, assetId, pageCount } = document;
  await cloud.workspace.createDocument({
    id,
    kind,
    title,
    folderId,
    assetId,
    pageCount,
    content,
  });
}

function nullIfMissing(error: unknown): null {
  if (error instanceof PersistenceError && error.code === 'not-found') return null;
  throw error;
}
