import { refreshTrash } from '@/features/history';
import { getRepositories, PersistenceError } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage, isStillHere } from '../lib/workspaceUtils';
import type { LibraryItem } from '../model/library';
import { describeItems, listNames } from '../model/moving';
import { discardSession, saveOpenSessions } from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';

interface Failure {
  item: LibraryItem;
  error: unknown;
}

const TOAST_ID = 'delete-items';

export function dismissDeleteMessage(): void {
  toast.dismiss(TOAST_ID);
}

export async function deleteItems(items: LibraryItem[]): Promise<void> {
  const repositories = getRepositories();
  const { deleted, failures } = await removeAll(items, 'can-be-restored');
  if (!isStillHere(repositories)) return;
  void refreshTrash();

  const [notKept, failed] = [failures.filter(isNotKept), failures.filter((it) => !isNotKept(it))];
  if (failed.length > 0) {
    reportFailure(failed);
  } else if (deleted.length > 0) {
    toast.info(`Deleted ${describeItems(deleted)}`, {
      id: TOAST_ID,
      description: `You can restore ${deleted.length === 1 ? 'it' : 'them'} from Recently deleted for 30 days.`,
      action: {
        label: 'Recently deleted',
        onClick: () => useUiStore.getState().openDialog({ type: 'recently-deleted' }),
      },
    });
  }
  if (notKept.length > 0) {
    useUiStore.getState().openDialog({
      type: 'delete',
      items: notKept.map(({ item }) => item),
      whyForGood: reasonOf(notKept),
    });
  }
}

export async function deleteForGood(items: LibraryItem[]): Promise<void> {
  const repositories = getRepositories();
  const { deleted, failures } = await removeAll(items, 'for-good');
  if (!isStillHere(repositories)) return;
  if (failures.length > 0) return reportFailure(failures);
  toast.info(`Permanently deleted ${describeItems(deleted)}`, { id: TOAST_ID });
}

async function removeAll(
  items: LibraryItem[],
  how: 'can-be-restored' | 'for-good',
): Promise<{ deleted: LibraryItem[]; failures: Failure[] }> {
  await saveOpenSessions();
  const deleted: LibraryItem[] = [];
  const failures: Failure[] = [];
  for (const item of items) {
    try {
      const documentIds = await useLibraryStore.getState().remove(item, how);
      documentIds.forEach(discardSession);
      const remaining = useLibraryStore.getState().documents.map(({ id }) => id);
      useEditorStore.getState().retain(new Set(remaining));
      deleted.push(item);
    } catch (error) {
      failures.push({ item, error });
    }
  }
  if (useExplorerStore.getState().isChoosing) useExplorerStore.getState().clear();
  return { deleted, failures };
}

function isNotKept({ error }: Failure): boolean {
  return error instanceof PersistenceError && error.code === 'unavailable';
}

function reportFailure(failures: Failure[]): void {
  toast.error(`Could not delete ${listNames(failures.map(({ item }) => item))}`, {
    id: TOAST_ID,
    description: reasonOf(failures),
  });
}

function reasonOf(failures: Failure[]): string {
  return errorMessage(failures[0]?.error, 'Something went wrong. Try again.');
}
