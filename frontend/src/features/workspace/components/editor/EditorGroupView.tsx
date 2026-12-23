/** One editor group: its tab strip with the buttons around it, and the active document below. */
import { useRef, type CSSProperties } from 'react';
import type { EditorGroup, TabRef } from '../../model/editorLayout';
import { centerShift, roomInGroup } from '../../model/panelRoom';
import { useEditorStore } from '../../state/editorStore';
import { useLibraryStore } from '../../state/libraryStore';
import { useTabDragStore } from '../../state/tabDragStore';
import { usePanelRoomContext } from '../shell/panelRoomContext';
import { useSteadyCanvas } from '../shell/useSteadyCanvas';
import { EditorHeader } from './EditorHeader';
import { EditorPane } from './EditorPane';
import { NoOpenDocument } from './NoOpenDocument';
import { PaneErrorBoundary } from './PaneErrorBoundary';

interface EditorGroupViewProps {
  group: EditorGroup;
  tabs: TabRef[];
  /** The outer groups lie partly below the side panels. */
  isLeftmost: boolean;
  isRightmost: boolean;
}

export function EditorGroupView({ group, tabs, isLeftmost, isRightmost }: EditorGroupViewProps) {
  const focusGroup = useEditorStore((s) => s.focusGroup);
  const focusThisGroup = () => focusGroup(group.id);
  const { activeTab } = group;
  const isPdf = useLibraryStore(
    (s) => s.documents.find(({ id }) => id === activeTab)?.kind === 'pdf',
  );

  const { target, settled } = usePanelRoomContext();
  const targetRoom = roomInGroup(target, { isLeftmost, isRightmost });
  const settledRoom = roomInGroup(settled, { isLeftmost, isRightmost });
  const paneRef = useRef<HTMLDivElement>(null);
  useSteadyCanvas(paneRef, settledRoom, isPdf);
  const paneStyle = {
    marginLeft: settledRoom.left,
    marginRight: settledRoom.right,
    '--glide-target': `${centerShift(targetRoom)}px`,
    '--glide-settled': `${centerShift(settledRoom)}px`,
  } as CSSProperties;

  return (
    <section
      aria-label={
        isLeftmost && isRightmost ? 'Editor' : isLeftmost ? 'Left editor' : 'Right editor'
      }
      className="flex h-full flex-col"
    >
      <EditorHeader group={group} tabs={tabs} isLeftmost={isLeftmost} isRightmost={isRightmost} />
      <div
        ref={paneRef}
        data-editor-group={group.id}
        style={paneStyle}
        // Capturing, because the canvas handles pointer events itself.
        onPointerDownCapture={focusThisGroup}
        onFocusCapture={focusThisGroup}
        className="relative min-h-0 flex-1 overflow-clip bg-paper"
      >
        {activeTab ? (
          <PaneErrorBoundary key={activeTab}>
            <EditorPane documentId={activeTab} isPdf={isPdf} />
          </PaneErrorBoundary>
        ) : (
          <NoOpenDocument />
        )}
        <DropHint groupId={group.id} />
      </div>
    </section>
  );
}

/** Shades the area a dragged tab would open in. */
function DropHint({ groupId }: { groupId: string }) {
  const target = useTabDragStore((s) => s.drag?.target);
  if (target?.type === 'split') {
    return <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-accent-soft" />;
  }
  if (target?.type === 'group' && target.groupId === groupId) {
    return <div className="pointer-events-none absolute inset-0 bg-accent-soft" />;
  }
  return null;
}
