/** The left panel of a notebook: the way back to the others, search, its documents and the account. */
import {
  ChartNoAxesColumn,
  ChevronLeft,
  FilePlus2,
  FolderPlus,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { RecentlyDeletedEntry } from '@/features/history';
import { IconButton, Kbd } from '@/shared/ui';
import { getWorkspaceAction, type WorkspaceActionId } from '../../actions/workspaceActions';
import { LOOSE_NOTES, LOOSE_NOTES_NAME } from '../../model/notebooks';
import { useExplorerStore } from '../../state/explorerStore';
import { useLibraryStore } from '../../state/libraryStore';
import { goHome } from '../../state/navigation';
import { usePlaceStore } from '../../state/placeStore';
import { useUiStore } from '../../state/uiStore';
import { ChoosingBar } from '../explorer/ChoosingBar';
import { Explorer } from '../explorer/Explorer';
import { AccountEntry } from './AccountEntry';
import { AddFilesMenu } from './AddFilesMenu';

export function Sidebar() {
  const quickOpen = getWorkspaceAction('quick-open');
  const home = getWorkspaceAction('home');
  const name = useNotebookName();
  const isChoosing = useExplorerStore((s) => s.isChoosing);

  return (
    <div className="flex h-full flex-col bg-surface-sidebar select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* The button that hides the sidebar lies in the corner, see PanelToggle. */}
      <div className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-12 pointer-coarse:h-12 pointer-coarse:pl-14">
        <button
          type="button"
          onClick={home.run}
          className="pressable -ml-1.5 flex h-7.5 min-w-0 items-center gap-1 rounded-md pr-2 pl-1 text-fg-muted hover:bg-surface-hover hover:text-fg pointer-coarse:h-10"
        >
          <ChevronLeft aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{home.label}</span>
        </button>
      </div>

      <div className="space-y-0.5 px-2 pt-1 pb-3">
        <button
          type="button"
          onClick={quickOpen.run}
          className="pressable flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active pointer-coarse:h-10"
        >
          <Search aria-hidden className="size-4 shrink-0" />
          <span className="flex-1 text-left">Go to document</span>
          <Kbd shortcut={quickOpen.shortcut ?? ''} className="pointer-coarse:hidden" />
        </button>
        <button
          type="button"
          onClick={() => goHome('study')}
          className="pressable flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active pointer-coarse:h-10"
        >
          <ChartNoAxesColumn aria-hidden className="size-4 shrink-0" />
          <span className="flex-1 text-left">Statistics</span>
        </button>
      </div>

      <div className="flex shrink-0 items-center pr-1.5 pb-1 pl-4">
        {isChoosing ? (
          <ChoosingBar />
        ) : (
          <>
            <h2 title={name} className="min-w-0 flex-1 truncate font-semibold">
              {name}
            </h2>
            <ActionButton id="new-draft" icon={FilePlus2} />
            <AddFilesMenu />
            {name !== LOOSE_NOTES_NAME && <ActionButton id="new-folder" icon={FolderPlus} />}
          </>
        )}
      </div>
      <Explorer />
      <RecentlyDeletedEntry
        onOpen={() => useUiStore.getState().openDialog({ type: 'recently-deleted' })}
      />

      <AccountEntry />
    </div>
  );
}

function useNotebookName(): string {
  const notebookId = usePlaceStore((s) => s.notebookId);
  const folder = useLibraryStore((s) => s.folders.find(({ id }) => id === notebookId));
  return folder?.name ?? (notebookId === LOOSE_NOTES ? LOOSE_NOTES_NAME : '');
}

interface ActionButtonProps {
  id: WorkspaceActionId;
  icon: LucideIcon;
}

function ActionButton({ id, icon: Icon }: ActionButtonProps) {
  const action = getWorkspaceAction(id);
  return (
    <IconButton label={action.label} shortcut={action.shortcut} size="sm" onClick={action.run}>
      <Icon />
    </IconButton>
  );
}
