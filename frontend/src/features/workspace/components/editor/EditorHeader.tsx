import { ChartNoAxesColumn, Columns2, Plus } from 'lucide-react';
import { TimerButton } from '@/features/study';
import { IconButton } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import type { EditorGroup, TabRef } from '../../model/editorLayout';
import { roomInGroup } from '../../model/panelRoom';
import { useEditorStore } from '../../state/editorStore';
import { goHome } from '../../state/navigation';
import { useIsCompactScreen } from '../../state/panelStore';
import { usePanelRoomContext } from '../shell/panelRoomContext';
import { TabStrip } from '../tabs/TabStrip';

interface EditorHeaderProps {
  group: EditorGroup;
  tabs: TabRef[];
  isLeftmost: boolean;
  isRightmost: boolean;
}

export function EditorHeader({ group, tabs, isLeftmost, isRightmost }: EditorHeaderProps) {
  const isCompact = useIsCompactScreen();
  const room = roomInGroup(usePanelRoomContext().target, { isLeftmost, isRightmost });
  const newDraft = getWorkspaceAction('new-draft');

  const createHere = () => {
    useEditorStore.getState().focusGroup(group.id);
    newDraft.run();
  };

  return (
    <header
      // Keeps clear of the panels, or of the buttons that open them.
      style={{
        paddingLeft: isLeftmost ? `max(${room.left}px, var(--panel-toggle-left))` : 0,
        paddingRight: isRightmost ? `max(${room.right}px, var(--panel-toggle-right))` : 0,
      }}
      className="flex h-[calc(2.5rem+env(safe-area-inset-top))] shrink-0 items-stretch border-b border-border bg-surface-sidebar pt-[env(safe-area-inset-top)] transition-[padding] duration-(--panel-slide) ease-panel pointer-coarse:h-[calc(3rem+env(safe-area-inset-top))]"
    >
      <TabStrip group={group} tabs={tabs} />
      <div className="flex shrink-0 items-center px-1">
        <IconButton label={newDraft.label} shortcut={newDraft.shortcut} onClick={createHere}>
          <Plus />
        </IconButton>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 pr-1.5">
        {isLeftmost && isRightmost && !isCompact && group.activeTab && <SplitButton />}
        {isRightmost && (
          <>
            <IconButton label="Statistics" onClick={() => goHome('study')}>
              <ChartNoAxesColumn />
            </IconButton>
            <TimerButton onOpenStatistics={() => goHome('study')} />
          </>
        )}
      </div>
    </header>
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
