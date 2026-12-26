import type { Repositories } from '@/services/persistence';
import { ArchiveWriter } from './ArchiveWriter';
import { ARCHIVE_MIME_TYPE } from './format';
import { backupReadme, sharedReadme } from './readme';
import { selectForArchive, type ArchiveSelection } from './selectItems';

export type WriteArchiveMode =
  { kind: 'backup'; account: object | null } | { kind: 'share'; selection: ArchiveSelection };

export interface WrittenArchive {
  file: Blob;

  incomplete: string[];
}

export async function writeArchive(
  repositories: Repositories,
  mode: WriteArchiveMode,
  onProgress?: (done: number, total: number) => void,
): Promise<WrittenArchive> {
  const isShared = mode.kind === 'share';
  const [allFolders, allDocuments] = await Promise.all([
    repositories.workspace.listFolders(),
    repositories.workspace.listDocuments(),
  ]);
  const { folders, documents } = selectForArchive(
    { folders: allFolders, documents: allDocuments },
    isShared ? mode.selection : undefined,
  );

  const writer = new ArchiveWriter(repositories, folders, isShared ? createPseudonyms() : sameId);
  for (const [index, document] of documents.entries()) {
    onProgress?.(index, documents.length);
    await writer.addDocument(document);
  }
  if (!isShared) {
    if (mode.account) writer.addText('account.json', JSON.stringify(mode.account, null, 2));

    const sessions = await repositories.study.listSessions().catch(() => []);
    if (sessions.length > 0) writer.addText('study.json', JSON.stringify(sessions, null, 2));
  }
  const file = isShared
    ? writer.finish(sharedReadme, ARCHIVE_MIME_TYPE)
    : writer.finish(backupReadme, 'application/zip');
  return { file, incomplete: [...writer.incomplete] };
}

function sameId(id: string): string {
  return id;
}

function createPseudonyms(): (id: string) => string {
  const pseudonyms = new Map<string, string>();
  return (id) => {
    const pseudonym = pseudonyms.get(id) ?? crypto.randomUUID();
    pseudonyms.set(id, pseudonym);
    return pseudonym;
  };
}
