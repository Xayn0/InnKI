/**
 * Moves guest data from this browser into the user's account: documents, and the study sessions along
 * with them.
 *
 * Safe to interrupt and run again: every step first looks at what already arrived. A local
 * document is deleted only after the account confirmed the same content, and only if it did not
 * change in the meantime.
 */
import { PersistenceError } from './errors';
import { referencedAssetIds, collectSceneAssetIds } from './lib/assetReferences';
import { deepEqual } from './lib/deepEqual';
import { parentsFirst } from './lib/folderTree';
import type { LocalRepositories } from './local/createLocalRepositories';
import type { AssetStore, DocumentContent, DocumentMeta, Repositories } from './types';

export interface ImportResult {
  imported: number;
  /** Documents that are still only on this device. */
  failed: Array<{ title: string; error: unknown }>;
}

/** Rejects if the folders cannot be created; nothing is deleted in that case. */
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
  // Oldest first, so the most recently edited draft is also the most recent one in the account.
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
  // They come second to the notes. What does not get across stays here for the next import.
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

/** Returns the ids of the local folders, all of which exist in the account afterwards. */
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
    // An earlier import copied this document, and one of the two was edited since. Keep both.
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

/** Files go first, so the account never lists a document whose PDF is missing. */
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

/**
 * A file that is gone must not hold up the writing around it. Unsaved work of an account can also refer
 * to files that are only in the account, where it finds them again.
 */
function nullIfMissing(error: unknown): null {
  if (error instanceof PersistenceError && error.code === 'not-found') return null;
  throw error;
}
