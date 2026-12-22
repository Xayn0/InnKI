/** The left panel: search, the document tree and the account. */
import { FilePlus2, FileUp, FolderPlus, PanelLeft, Search, type LucideIcon } from 'lucide-react';
import { IconButton, Kbd } from '@/shared/ui';
import { getWorkspaceAction, type WorkspaceActionId } from '../../actions/workspaceActions';
import { Explorer } from '../explorer/Explorer';
import { AccountEntry } from './AccountEntry';

export function Sidebar() {
  const quickOpen = getWorkspaceAction('quick-open');

  return (
    <div className="flex h-full flex-col bg-surface-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-4 pointer-coarse:h-12">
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
        <ActionButton id="toggle-sidebar" icon={PanelLeft} label="Hide sidebar" />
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
        <h2 className="flex-1 text-xs font-medium text-fg-muted">Documents</h2>
        <ActionButton id="new-draft" icon={FilePlus2} />
        <ActionButton id="upload-pdf" icon={FileUp} />
        <ActionButton id="new-folder" icon={FolderPlus} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <Explorer />
      </div>

      <AccountEntry />
    </div>
  );
}

interface ActionButtonProps {
  id: WorkspaceActionId;
  icon: LucideIcon;
  label?: string;
}

function ActionButton({ id, icon: Icon, label }: ActionButtonProps) {
  const action = getWorkspaceAction(id);
  return (
    <IconButton
      label={label ?? action.label}
      shortcut={action.shortcut}
      size="sm"
      onClick={action.run}
    >
      <Icon />
    </IconButton>
  );
}
