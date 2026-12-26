import {
  collectSceneAssetIds,
  ensureFiles,
  getRepositories,
  referencedAssetIds,
  writeNote,
  type AssetStore,
  type DocumentContent,
  type DocumentMeta,
  type Repositories,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage, isStillHere } from '../lib/workspaceUtils';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor } from '../state/navigation';
import { currentRoot } from '../state/placeStore';
import type { UnsavedChanges } from './unsavedChanges';

export interface Leftover {
  document: Pick<DocumentMeta, 'id' | 'title' | 'kind' | 'assetId' | 'pageCount'>;
  content: DocumentContent;

  owner: string | null;

  assets: AssetStore;

  changes: UnsavedChanges | null;
}

let waiting: Leftover[] = [];

const offers = new Map<string, Leftover[]>();

export function offerDeletedDocuments(documents: DocumentMeta[], leftovers: Leftover[]): void {
  const [first] = documents;
  if (!first) return;
  const subject =
    documents.length === 1 ? `“${first.title}” was` : `${documents.length} documents were`;
  offer(leftovers, { message: `${subject} deleted in another window or on another device` });
}

export function offerUnsavedWork(leftovers: Leftover[]): void {
  const [first] = leftovers;
  if (!first) return;
  holdUnsavedWork(leftovers);
  const [subject, verb] =
    leftovers.length === 1 ? [`“${first.document.title}”`, 'has'] : ['Some documents', 'have'];
  offer(leftovers, {
    message: `${subject} ${verb} changes that could not be saved`,
    description: getRepositories().accountId
      ? 'You can keep a copy in your account.'
      : 'You can keep a copy in this browser. Everyone who uses it can open that copy.',
  });
}

export function holdUnsavedWork(leftovers: Leftover[]): void {
  waiting = [...waiting, ...leftovers];
}

export function handBackUnsavedWork(owner: string | null): void {
  const isHandedBack = ({ document, changes, owner: itsOwner }: Leftover) =>
    itsOwner === owner &&
    changes !== null &&
    writeNote('unsaved', document.id, owner, changes) !== null;
  waiting = waiting.filter((leftover) => !isHandedBack(leftover));
}

export function withdrawOffers(): void {
  for (const id of offers.keys()) toast.dismiss(id);
  offers.clear();
}

export function hasOpenOffers(): boolean {
  return [...offers.values()].some((leftovers) => leftovers.some((item) => waiting.includes(item)));
}

function offer(leftovers: Leftover[], text: { message: string; description?: string }): void {
  const label = leftovers.length > 1 ? 'Keep copies' : 'Keep a copy';
  const id = toast.info(text.message, {
    description: text.description,
    duration: Infinity,
    action: leftovers.length > 0 ? { label, onClick: () => void accept(id) } : undefined,
  });
  offers.set(id, leftovers);
}

async function accept(offerId: string): Promise<void> {
  const leftovers = offers.get(offerId) ?? [];
  offers.delete(offerId);
  const repositories = getRepositories();
  for (const leftover of leftovers) {
    try {
      await keepCopy(leftover, repositories);
      waiting = waiting.filter((item) => item !== leftover);
    } catch (error) {
      if (!isStillHere(repositories)) return;
      offer([leftover], {
        message: `Could not keep “${leftover.document.title}”`,
        description: errorMessage(error, 'Something went wrong. Try again.'),
      });
    }
  }
}

async function keepCopy(
  { document, content, owner, assets, changes }: Leftover,
  repositories: Repositories,
): Promise<void> {
  const { kind, assetId, pageCount } = document;
  const files = referencedAssetIds({ assetId, sceneAssetIds: collectSceneAssetIds(content.scene) });
  const missing = await ensureFiles(files, repositories.assets, assets);
  if (!isStillHere(repositories)) throw new Error('The user has signed in or out.');

  const title = changes ? `${document.title} (unsaved copy)` : document.title;
  const copy = await useLibraryStore.getState().createDocument({
    kind,
    title,
    folderId: currentRoot(),
    assetId,
    pageCount,
    content,
    accountId: owner !== (repositories.accountId ?? null) ? (owner ?? undefined) : undefined,
  });
  openInEditor(copy.id);
  if (missing.length > 0) {
    toast.info(`The files of “${title}” are missing`, {
      description: changes
        ? 'PDF pages and pictures are still in your account. They come back when you sign in and move the copy there.'
        : 'PDF pages and pictures could not be kept. Everything you wrote is there.',
      duration: Infinity,
    });
  }
}
