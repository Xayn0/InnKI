/** The label that follows the pointer while a tab is dragged. */
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLibraryStore } from '../../state/libraryStore';
import { useTabDragStore } from '../../state/tabDragStore';

export function TabDragPreview() {
  const documentId = useTabDragStore((s) => s.drag?.tab.documentId);
  const title = useLibraryStore((s) => s.documents.find(({ id }) => id === documentId)?.title);
  const ref = useRef<HTMLDivElement>(null);

  // Written directly to the element: a render per pointer move would lag behind the finger.
  useLayoutEffect(() => {
    if (!documentId) return;
    const follow = () => {
      const pointer = useTabDragStore.getState().drag?.pointer;
      if (!pointer || !ref.current) return;
      // Above the pointer, where a finger does not cover it, or below it at the top of the screen.
      const y = pointer.y > 56 ? pointer.y - 44 : pointer.y + 24;
      ref.current.style.translate = `${pointer.x + 12}px ${y}px`;
    };
    follow();
    return useTabDragStore.subscribe(follow);
  }, [documentId]);

  if (!documentId) return null;
  return createPortal(
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-50 max-w-52 truncate rounded-md bg-surface-raised px-3 py-1.5 text-sm shadow-popover"
    >
      {title}
    </div>,
    document.body,
  );
}
