/** Moves folders and documents, and offers to put them back. Failures are reported here. */
import { toast } from '@/shared/ui';
import { errorMessage } from '../lib/errorMessage';
import { refreshLibrary } from '../lifecycle/connectWorkspace';
import type { LibraryItem } from '../model/library';
import { checkMove, describeItems, listNames } from '../model/moving';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { closeTabsOfOthers } from '../state/navigation';

interface Move {
  /** As it was before the move, so `parentId` says where it came from. */
  item: LibraryItem;
  folderId: string | null;
}

interface Outcome {
  moved: Move[];
  failed: LibraryItem[];
  /** Why the first of them failed. */
  error?: unknown;
}

/** Only the latest move can be undone, so its message takes the place of the one before. */
const TOAST_ID = 'move-items';

/** Takes the message about the latest move off the screen, where it covers folders and questions. */
export function dismissMoveMessage(): void {
  toast.dismiss(TOAST_ID);
}

/**
 * Moves the items into a folder, or to the loose notes if it is null. A closed folder stays closed, so
 * that the list does not jump while the user puts away one thing after the other.
 */
export async function moveItems(items: LibraryItem[], folderId: string | null): Promise<void> {
  const { folders } = useLibraryStore.getState();
  const check = checkMove(items, folderId, folders);
  if (check.type === 'blocked') return;

  if (useExplorerStore.getState().isChoosing) useExplorerStore.getState().clear();
  const outcome = await save(check.items.map((item) => ({ item, folderId })));

  closeTabsOfOthers();
  const undoMove = outcome.moved.length > 0 ? () => void undoMoves(outcome.moved) : null;
  useExplorerStore.setState({ undoMove });
  const undo = undoMove ? { label: 'Undo', onClick: undoMove } : undefined;
  if (outcome.failed.length > 0) return reportFailure('move', outcome, undo);
  const folder = folders.find(({ id }) => id === folderId);
  const place = folder ? `“${folder.name}”` : 'the loose notes';
  toast.success(`Moved ${describeItems(check.items)} to ${place}`, { id: TOAST_ID, action: undo });
}

async function undoMoves(moves: Move[]): Promise<void> {
  useExplorerStore.setState({ undoMove: null });
  const back = moves.map(({ item, folderId }) => ({
    item: { ...item, parentId: folderId },
    folderId: item.parentId,
  }));
  const outcome = await save(back);
  if (outcome.failed.length > 0) return reportFailure('move back', outcome);
  toast.success(`Moved ${describeItems(moves.map(({ item }) => item))} back`, { id: TOAST_ID });
}

/** The explorer shows all moves at once, and takes back those that could not be saved. */
async function save(moves: Move[]): Promise<Outcome> {
  const { move } = useLibraryStore.getState();
  const results = await Promise.allSettled(moves.map(({ item, folderId }) => move(item, folderId)));
  const isSaved = (_: unknown, index: number) => results[index]?.status === 'fulfilled';
  return {
    moved: moves.filter(isSaved),
    failed: moves.filter((move, index) => !isSaved(move, index)).map(({ item }) => item),
    error: results.find((result) => result.status === 'rejected')?.reason,
  };
}

function reportFailure(
  verb: 'move' | 'move back',
  { moved, failed, error }: Outcome,
  action?: { label: string; onClick: () => void },
): void {
  const total = moved.length + failed.length;
  const reason = errorMessage(error, 'Something went wrong. Try again.');
  toast.error(
    total === 1
      ? `Could not ${verb} ${describeItems(failed)}`
      : `Could not ${verb} ${failed.length} of ${total} items`,
    {
      id: TOAST_ID,
      description: total === 1 ? reason : `Not moved: ${listNames(failed)}. ${reason}`,
      action,
    },
  );
  // Something may have been deleted elsewhere, or have been saved before the connection broke.
  void refreshLibrary(0);
}
