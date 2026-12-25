/**
 * Work that has lost its place: its document was deleted elsewhere, or its account was signed out before
 * everything was saved. It exists only in this page, and the user is asked whether to keep a copy.
 *
 * It is never stored without that question. This may be a shared device, and whatever is stored outside
 * the account can be opened by anyone who uses the browser.
 */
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
import { errorMessage } from '../lib/errorMessage';
import { isStillHere } from '../lib/isStillHere';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor } from '../state/navigation';
import { currentRoot } from '../state/placeStore';
import type { UnsavedChanges } from './unsavedChanges';

export interface Leftover {
  document: Pick<DocumentMeta, 'id' | 'title' | 'kind' | 'assetId' | 'pageCount'>;
  content: DocumentContent;
  /** The account that it is from, or null for a guest. */
  owner: string | null;
  /** Where its files were. */
  assets: AssetStore;
  /** What its owner still has to save. Null when the document itself is gone. */
  changes: UnsavedChanges | null;
}

/** Work that is nowhere else, until it is kept or its owner is back. */
let waiting: Leftover[] = [];
/** The offers on screen, by the id of their toast. */
const offers = new Map<string, Leftover[]>();

/** One message for all of them, because only a few messages fit on the screen at the same time. */
export function offerDeletedDocuments(documents: DocumentMeta[], leftovers: Leftover[]): void {
  const [first] = documents;
  if (!first) return;
  const subject =
    documents.length === 1 ? `“${first.title}” was` : `${documents.length} documents were`;
  offer(leftovers, { message: `${subject} deleted in another window or on another device` });
}

/** Asks about work that could not be saved. */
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

/** Keeps work in this page until its owner comes back. Nobody else gets to hear of it. */
export function holdUnsavedWork(leftovers: Leftover[]): void {
  waiting = [...waiting, ...leftovers];
}

/** Turns the work of whoever is here now back into notes, which are then applied and saved. */
export function handBackUnsavedWork(owner: string | null): void {
  const isHandedBack = ({ document, changes, owner: itsOwner }: Leftover) =>
    itsOwner === owner &&
    changes !== null &&
    writeNote('unsaved', document.id, owner, changes) !== null;
  waiting = waiting.filter((leftover) => !isHandedBack(leftover));
}

/** Takes back every offer, because someone else may be in front of the screen now. */
export function withdrawOffers(): void {
  for (const id of offers.keys()) toast.dismiss(id);
  offers.clear();
}

/** Whether closing the page would lose work that the user is being asked about. */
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
      // Someone else is here now, who must not hear of it. It waits for its owner.
      if (!isStillHere(repositories)) return;
      offer([leftover], {
        message: `Could not keep “${leftover.document.title}”`,
        description: errorMessage(error, 'Something went wrong. Try again.'),
      });
    }
  }
}

/** Creates the copy for whoever has asked for it: in this browser for guests, else in their account. */
async function keepCopy(
  { document, content, owner, assets, changes }: Leftover,
  repositories: Repositories,
): Promise<void> {
  const { kind, assetId, pageCount } = document;
  const files = referencedAssetIds({ assetId, sceneAssetIds: collectSceneAssetIds(content.scene) });
  const missing = await ensureFiles(files, repositories.assets, assets);
  if (!isStillHere(repositories)) throw new Error('The user has signed in or out.');
  // The original still exists, unless it was deleted.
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
