/** The left panel: search, the document tree and the account. */
import {
  FileInput,
  FilePlus2,
  FileUp,
  FolderPlus,
  NotebookPen,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { RecentlyDeletedEntry } from '@/features/history';
import { IconButton, Kbd } from '@/shared/ui';
import { getWorkspaceAction, type WorkspaceActionId } from '../../actions/workspaceActions';
import { useExplorerStore } from '../../state/explorerStore';
import { useUiStore } from '../../state/uiStore';
import { ChoosingBar } from '../explorer/ChoosingBar';
import { Explorer } from '../explorer/Explorer';
import { AccountEntry } from './AccountEntry';

export function Sidebar() {
  const quickOpen = getWorkspaceAction('quick-open');
  const isChoosing = useExplorerStore((s) => s.isChoosing);

  return (
    <div className="flex h-full flex-col bg-surface-sidebar select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* The button that hides the sidebar lies in the corner, see PanelToggle. */}
      <div className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-12 pointer-coarse:h-12 pointer-coarse:pl-14">
        <img
          src={`${import.meta.env.BASE_URL}logo.svg`}
          alt=""
          width={20}
          height={20}
          className="rounded-sm"
        />
        <span translate="no" className="flex-1 font-semibold">
          InnKI
        </span>
      </div>

      <div className="px-2 pt-1 pb-3">
        <button
          type="button"
          onClick={quickOpen.run}
          className="pressable flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active pointer-coarse:h-10"
        >
          <Search aria-hidden className="size-4 shrink-0" />
          <span className="flex-1 text-left">Go to document</span>
          <Kbd shortcut={quickOpen.shortcut ?? ''} className="pointer-coarse:hidden" />
        </button>
      </div>

      <div className="flex shrink-0 items-center pr-1.5 pb-1 pl-4">
        {isChoosing ? (
          <ChoosingBar />
        ) : (
          <>
            <h2 className="flex-1 text-xs font-medium text-fg-muted">Documents</h2>
            <ActionButton id="new-draft" icon={FilePlus2} />
            <ActionButton id="upload-pdf" icon={FileUp} />
            <ActionButton id="import-onenote" icon={NotebookPen} />
            <ActionButton id="open-file" icon={FileInput} />
            <ActionButton id="new-folder" icon={FolderPlus} />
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
