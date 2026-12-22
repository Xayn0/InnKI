import { Columns2, PanelLeft, Plus } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import type { EditorGroup, TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { selectIsPanelOpen, useIsCompactScreen, usePanelStore } from '../../state/panelStore';
import { TabStrip } from '../tabs/TabStrip';
import { ShowAssistantButton } from './ShowAssistantButton';

interface EditorHeaderProps {
  group: EditorGroup;
  tabs: TabRef[];
  isLeftmost: boolean;
  isRightmost: boolean;
}

export function EditorHeader({ group, tabs, isLeftmost, isRightmost }: EditorHeaderProps) {
  const isCompact = useIsCompactScreen();
  // A drawer slides over this header, so only a docked sidebar makes the button redundant.
  const isSidebarDocked = usePanelStore((s) => s.docked.sidebar) && !isCompact;
  const isAssistantOpen = usePanelStore(selectIsPanelOpen('assistant', isCompact));
  const newDraft = getWorkspaceAction('new-draft');

  const createHere = () => {
    useEditorStore.getState().focusGroup(group.id);
    newDraft.run();
  };

  return (
    <header
      className={cn(
        'box-content flex h-10 shrink-0 items-stretch border-b border-border bg-surface-sidebar pt-[env(safe-area-inset-top)] pointer-coarse:h-12',
        isLeftmost && !isSidebarDocked && 'pl-[env(safe-area-inset-left)]',
        isRightmost && !isAssistantOpen && 'pr-[env(safe-area-inset-right)]',
      )}
    >
      {isLeftmost && !isSidebarDocked && <ShowSidebarButton />}
      <TabStrip group={group} tabs={tabs} />
      <div className="flex shrink-0 items-center px-1">
        <IconButton label={newDraft.label} shortcut={newDraft.shortcut} onClick={createHere}>
          <Plus />
        </IconButton>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 pr-1.5">
        {isLeftmost && isRightmost && !isCompact && group.activeTab && <SplitButton />}
        {isRightmost && !isAssistantOpen && <ShowAssistantButton />}
      </div>
    </header>
  );
}

function ShowSidebarButton() {
  const toggle = getWorkspaceAction('toggle-sidebar');
  return (
    <div className="flex shrink-0 items-center border-r border-border px-1.5">
      <IconButton label="Show sidebar" shortcut={toggle.shortcut} onClick={toggle.run}>
        <PanelLeft />
      </IconButton>
    </div>
  );
}

function SplitButton() {
  const split = getWorkspaceAction('split-right');
  return (
    <IconButton label={split.label} shortcut={split.shortcut} onClick={split.run}>
      <Columns2 />
    </IconButton>
  );
}
