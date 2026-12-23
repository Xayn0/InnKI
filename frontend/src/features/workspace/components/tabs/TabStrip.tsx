/** The tabs of an editor group. Arrow keys move between tabs, Delete closes the focused one. */
import { Fragment, useEffect, useRef, type KeyboardEvent } from 'react';
import type { EditorGroup, TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { useLibraryStore } from '../../state/libraryStore';
import { useIsCompactScreen } from '../../state/panelStore';
import { useTabDragStore } from '../../state/tabDragStore';
import { Tab } from './Tab';

interface TabStripProps {
  /** The group whose content is shown below the strip. */
  group: EditorGroup;
  /** Usually the group's own tabs; on narrow screens those of both groups. */
  tabs: TabRef[];
}

export function TabStrip({ group, tabs }: TabStripProps) {
  const documents = useLibraryStore((s) => s.documents);
  const groups = useEditorStore((s) => s.layout.groups);
  const isGroupFocused = useEditorStore((s) => s.layout.focusedGroupId === group.id);
  const isSplitVisible = !useIsCompactScreen() && groups.length > 1;
  const dropTarget = useTabDragStore((s) => s.drag?.target);

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    // Also reports the size it starts with. Later on, a split or a side panel can take away the room.
    const observer = new ResizeObserver(() => {
      const activeTab = strip.querySelector('[role=tab][aria-selected=true]')?.parentElement;
      activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, [group.activeTab]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const elements = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')];
    const index = elements.indexOf(event.target as HTMLElement);
    const tab = tabs[index];
    if (!tab) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => elements.at(index - 1)?.focus(),
      ArrowRight: () => elements[(index + 1) % elements.length]?.focus(),
      Home: () => elements[0]?.focus(),
      End: () => elements.at(-1)?.focus(),
      Delete: () => useEditorStore.getState().close(tab),
    };
    const run = keys[event.key];
    if (!run) return;
    event.preventDefault();
    run();
  };

  const isDropTarget = (groupId: string, index: number) =>
    dropTarget?.type === 'strip' && dropTarget.groupId === groupId && dropTarget.index === index;

  return (
    <div
      ref={ref}
      role="tablist"
      data-tab-strip
      aria-label="Open documents"
      onKeyDown={handleKeyDown}
      className="flex min-w-0 touch-pan-x overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
    >
      {tabs.map((tab) => {
        const document = documents.find(({ id }) => id === tab.documentId);
        const ownTabs = groups.find(({ id }) => id === tab.groupId)?.tabs ?? [];
        const index = ownTabs.indexOf(tab.documentId);
        const isLast = index === ownTabs.length - 1;
        if (!document) return null;
        return (
          <Fragment key={`${tab.groupId}:${tab.documentId}`}>
            {isDropTarget(tab.groupId, index) && <DropMarker />}
            <Tab
              document={document}
              tab={tab}
              index={index}
              isActive={tab.groupId === group.id && tab.documentId === group.activeTab}
              isGroupFocused={isGroupFocused}
              marksFocus={isSplitVisible && isGroupFocused}
            />
            {isLast && isDropTarget(tab.groupId, index + 1) && <DropMarker />}
          </Fragment>
        );
      })}
    </div>
  );
}

/** Takes no width, so that the tabs do not move away from under the pointer. */
function DropMarker() {
  return <span aria-hidden className="relative z-10 -mx-px w-0.5 shrink-0 bg-accent" />;
}
