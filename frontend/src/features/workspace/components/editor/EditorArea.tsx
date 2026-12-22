/** The middle of the workspace: one editor group, or two with a divider between them. */
import { useRef } from 'react';
import { focusedGroup, mergedTabs } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { SPLIT_LIMITS, useIsCompactScreen, usePanelStore } from '../../state/panelStore';
import { ResizeHandle } from '../shell/ResizeHandle';
import { TabDragPreview } from '../tabs/TabDragPreview';
import { EditorGroupView } from './EditorGroupView';

export function EditorArea() {
  const layout = useEditorStore((s) => s.layout);
  const splitRatio = usePanelStore((s) => s.splitRatio);
  const setSplitRatio = usePanelStore((s) => s.setSplitRatio);
  const isCompact = useIsCompactScreen();
  const ref = useRef<HTMLDivElement>(null);

  const [first, second] = isCompact ? [focusedGroup(layout)] : layout.groups;
  if (!first) return null;
  const tabsOf = (group: typeof first) =>
    isCompact
      ? mergedTabs(layout)
      : group.tabs.map((documentId) => ({ groupId: group.id, documentId }));

  return (
    <div ref={ref} className="flex h-full min-w-0">
      <div className="min-w-0" style={{ flex: second ? `0 0 ${splitRatio * 100}%` : '1 1 0%' }}>
        <EditorGroupView group={first} tabs={tabsOf(first)} isLeftmost isRightmost={!second} />
      </div>
      {second && (
        <div className="relative min-w-0 flex-1 border-l border-border">
          <EditorGroupView group={second} tabs={tabsOf(second)} isLeftmost={false} isRightmost />
          <ResizeHandle
            label="Resize editor groups"
            value={splitRatio}
            limits={SPLIT_LIMITS}
            unitsPerPixel={() => 1 / (ref.current?.offsetWidth ?? window.innerWidth)}
            onChange={setSplitRatio}
            className="-left-1 pointer-coarse:-left-2.5"
          />
        </div>
      )}
      <TabDragPreview />
    </div>
  );
}
