import { Columns2, History, PencilLine, X } from 'lucide-react';
import type { ReactElement } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/shared/ui';
import { exportEntries } from '../../actions/exportActions';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import type { TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { useIsCompactScreen } from '../../state/panelStore';
import { useUiStore } from '../../state/uiStore';
import { keepFocusForRenaming } from '../keepFocusForRenaming';

export function TabContextMenu({ tab, children }: { tab: TabRef; children: ReactElement }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={keepFocusForRenaming}>
        <TabMenuItems tab={tab} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function TabMenuItems({ tab }: { tab: TabRef }) {
  const { layout, activate, close, splitRight, moveToOtherGroup } = useEditorStore.getState();
  const isCompact = useIsCompactScreen();
  const group = layout.groups.find(({ id }) => id === tab.groupId);
  const isSplit = layout.groups.length > 1;
  const otherTabs = group?.tabs.filter((documentId) => documentId !== tab.documentId) ?? [];

  const rename = () => {
    activate(tab);
    useUiStore.getState().startRenaming({ itemId: tab.documentId, place: 'tab' });
  };
  const closeOthers = () => {
    for (const documentId of otherTabs) close({ groupId: tab.groupId, documentId });
  };

  return (
    <>
      <ContextMenuItem icon={<PencilLine />} onSelect={rename}>
        Rename
      </ContextMenuItem>
      <ContextMenuItem
        icon={<History />}
        onSelect={() =>
          useUiStore.getState().openDialog({ type: 'version-history', documentId: tab.documentId })
        }
      >
        Version history
      </ContextMenuItem>
      {exportEntries(tab.documentId).map(({ label, icon: Icon, run }) => (
        <ContextMenuItem key={label} icon={<Icon />} onSelect={run}>
          {label}
        </ContextMenuItem>
      ))}
      {!isCompact && (
        <>
          <ContextMenuSeparator />
          {!isSplit && (
            <ContextMenuItem icon={<Columns2 />} onSelect={() => splitRight(tab.documentId)}>
              Split right
            </ContextMenuItem>
          )}
          {(isSplit || otherTabs.length > 0) && (
            <ContextMenuItem icon={<Columns2 />} onSelect={() => moveToOtherGroup(tab)}>
              {isSplit ? 'Move to other side' : 'Move to the right'}
            </ContextMenuItem>
          )}
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<X />}
        shortcut={getWorkspaceAction('close-tab').shortcut}
        onSelect={() => close(tab)}
      >
        Close
      </ContextMenuItem>
      {otherTabs.length > 0 && (
        <ContextMenuItem onSelect={closeOthers}>Close other tabs</ContextMenuItem>
      )}
    </>
  );
}
