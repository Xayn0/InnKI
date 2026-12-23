/** One editor group: its tab strip with the buttons around it, and the active document below. */
import { useTabDragStore } from '../../state/tabDragStore';
import type { EditorGroup, TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { EditorHeader } from './EditorHeader';
import { EditorPane } from './EditorPane';
import { NoOpenDocument } from './NoOpenDocument';
import { PaneErrorBoundary } from './PaneErrorBoundary';

interface EditorGroupViewProps {
  group: EditorGroup;
  tabs: TabRef[];
  /** The outer groups carry the buttons that bring back the side panels. */
  isLeftmost: boolean;
  isRightmost: boolean;
}

export function EditorGroupView({ group, tabs, isLeftmost, isRightmost }: EditorGroupViewProps) {
  const focusGroup = useEditorStore((s) => s.focusGroup);
  const focusThisGroup = () => focusGroup(group.id);
  const { activeTab } = group;

  return (
    <section
      aria-label={
        isLeftmost && isRightmost ? 'Editor' : isLeftmost ? 'Left editor' : 'Right editor'
      }
      className="flex h-full flex-col"
    >
      <EditorHeader group={group} tabs={tabs} isLeftmost={isLeftmost} isRightmost={isRightmost} />
      <div
        data-editor-group={group.id}
        // Not on the header: its button for the assistant is about the document used last, which may
        // be in the other group. Capturing, because the canvas handles pointer events itself.
        onPointerDownCapture={focusThisGroup}
        onFocusCapture={focusThisGroup}
        className="relative min-h-0 flex-1 bg-paper"
      >
        {activeTab ? (
          <PaneErrorBoundary key={activeTab}>
            <EditorPane documentId={activeTab} />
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
