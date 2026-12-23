import { useLibraryStore } from '../../state/libraryStore';
import { useTabDragStore } from '../../state/tabDragStore';
import { DragLabel } from '../DragLabel';

/** Shows which tab is being dragged. */
export function TabDragPreview() {
  const documentId = useTabDragStore((s) => s.drag?.tab.documentId);
  const title = useLibraryStore((s) => s.documents.find(({ id }) => id === documentId)?.title);

  if (!documentId) return null;
  return (
    <DragLabel store={useTabDragStore}>
      <span className="max-w-46 truncate">{title}</span>
    </DragLabel>
  );
}
