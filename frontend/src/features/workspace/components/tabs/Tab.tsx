import { CircleAlert, FileText, PencilLine, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DocumentMeta } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { renameItem } from '../../actions/libraryActions';
import { isSameTab, type TabRef } from '../../model/editorLayout';
import { documentItem } from '../../model/library';
import { useSessionStore } from '../../sessions/sessionStore';
import { useEditorStore } from '../../state/editorStore';
import { useTabDragStore } from '../../state/tabDragStore';
import { useUiStore } from '../../state/uiStore';
import { NameInput } from '../NameInput';
import { startTabDrag } from './startTabDrag';
import { TabContextMenu } from './TabContextMenu';

interface TabProps {
  document: DocumentMeta;
  tab: TabRef;
  /** Position within its group, for drops. */
  index: number;
  isActive: boolean;
  /** Whether the tab's group is the one the user works in. */
  isGroupFocused: boolean;
  /** In a split, a line on the active tab shows which side the assistant works on. */
  marksFocus: boolean;
}

export function Tab({ document, tab, index, isActive, isGroupFocused, marksFocus }: TabProps) {
  const { activate, close } = useEditorStore.getState();
  const { startRenaming, stopRenaming } = useUiStore.getState();
  const isRenaming = useUiStore(
    ({ renaming }) => renaming?.place === 'tab' && renaming.itemId === document.id && isActive,
  );
  const isDragged = useTabDragStore(({ drag }) => drag !== null && isSameTab(drag.tab, tab));
  const saveFailed = useSessionStore(({ entries }) => {
    const entry = entries[document.id];
    return entry?.status === 'ready' && entry.saveStatus === 'failed';
  });

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isActive) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [isActive]);

  const Icon = document.kind === 'pdf' ? FileText : PencilLine;

  return (
    <TabContextMenu tab={tab}>
      <div
        ref={ref}
        role="presentation"
        data-tab-group={tab.groupId}
        data-tab-index={index}
        onPointerDown={(event) => startTabDrag(event, tab)}
        // A middle click closes the tab. Its press would otherwise start autoscrolling on Windows.
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        onAuxClick={(event) => {
          if (event.button === 1) close(tab);
        }}
        onDoubleClick={() => startRenaming({ itemId: document.id, place: 'tab' })}
        className={cn(
          'group/tab relative flex max-w-52 min-w-28 shrink-0 items-center border-r border-border [-webkit-touch-callout:none]',
          isActive ? 'bg-surface' : 'hover:bg-surface-hover',
          isActive && marksFocus && 'shadow-[inset_0_2px_var(--accent)]',
          isDragged && 'opacity-40',
        )}
      >
        {isRenaming ? (
          <NameInput
            name={document.title}
            onSubmit={(name) => void renameItem(documentItem(document), name)}
            onClose={stopRenaming}
            className="mx-2"
          />
        ) : (
          <button
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={saveFailed ? `${document.title} (not saved)` : document.title}
            title={document.title}
            tabIndex={isActive ? 0 : -1}
            onClick={() => activate(tab)}
            className={cn(
              'flex h-full min-w-0 flex-1 cursor-default items-center gap-2 pl-3 text-left select-none focus-visible:-outline-offset-2',
              isActive && isGroupFocused ? 'text-fg' : 'text-fg-muted',
              // Keeps the title clear of the close button that appears on hover.
              isActive ? 'pr-1' : 'pr-3 group-hover/tab:pr-1',
            )}
          >
            {saveFailed ? (
              <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" />
            ) : (
              <Icon aria-hidden className="size-4 shrink-0 opacity-70" />
            )}
            <span className="truncate">{document.title}</span>
          </button>
        )}
        <button
          type="button"
          aria-label={`Close ${document.title}`}
          tabIndex={-1}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={() => close(tab)}
          className={cn(
            'pressable mr-1.5 size-6 shrink-0 items-center justify-center rounded-sm text-fg-muted hover:bg-surface-active hover:text-fg pointer-coarse:mr-0 pointer-coarse:size-10',
            isActive ? 'flex' : 'hidden pointer-fine:group-hover/tab:flex',
          )}
        >
          <X aria-hidden className="size-3.5 pointer-coarse:size-4" />
        </button>
      </div>
    </TabContextMenu>
  );
}
