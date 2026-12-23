/** The rows of the explorer, with the mouse, touch and keyboard input that selects and moves them. */
import { useMemo, useState, type FocusEvent, type Ref, type RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import type { ExplorerRow } from '../../model/library';
import { subtreeSpan } from '../../model/rowGeometry';
import { selectFocusedDocumentId, useEditorStore } from '../../state/editorStore';
import { selectDropFolderId, useExplorerDragStore } from '../../state/explorerDragStore';
import { useExplorerStore } from '../../state/explorerStore';
import { usePanelStore } from '../../state/panelStore';
import { DropZone } from './DropZone';
import { ExplorerItem } from './ExplorerItem';
import { SelectionRectangle } from './SelectionRectangle';
import { useExplorerPointer } from './useExplorerPointer';
import { useRowActions } from './useRowActions';
import { useTreeKeyboard } from './useTreeKeyboard';

interface ExplorerTreeProps {
  ref: Ref<HTMLDivElement>;
  scrollerRef: RefObject<HTMLElement | null>;
  rows: ExplorerRow[];
}

export function ExplorerTree({ ref, scrollerRef, rows }: ExplorerTreeProps) {
  const currentId = useEditorStore(selectFocusedDocumentId);
  const { ids: selectedIds } = useExplorerStore((s) => s.selection);
  const isChoosing = useExplorerStore((s) => s.isChoosing);
  const setFolderExpanded = usePanelStore((s) => s.setFolderExpanded);
  const draggedIds = useDraggedIds(rows);
  const cannotDrop = useExplorerDragStore((s) => s.drag && selectDropFolderId(s) === undefined);
  const [lastFocusedId, setLastFocusedId] = useState<string | null>(null);

  const { activate, click } = useRowActions(rows);
  const handleKeyDown = useTreeKeyboard({
    rows,
    onActivate: activate,
    onExpand: setFolderExpanded,
  });
  const pointerHandlers = useExplorerPointer(scrollerRef, rows);

  const isVisible = (id: string | null) => rows.some(({ item }) => item.id === id);
  const tabStopId = [lastFocusedId, currentId].find(isVisible) ?? rows[0]?.item.id;
  const hasFolders = rows.some(({ item }) => item.type === 'folder');
  // The open document stands out anyway. Selecting it alone, as a click does, adds nothing to that.
  const hidesSelection = !isChoosing && selectedIds.size === 1;

  return (
    <div
      ref={ref}
      role="tree"
      aria-label="Documents"
      aria-multiselectable
      // Takes the focus after a click on the empty space, so that the keyboard keeps working.
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onFocus={(event: FocusEvent<HTMLElement>) =>
        setLastFocusedId(
          event.target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId ?? null,
        )
      }
      onClick={(event) => {
        // While choosing by touch, a tap that misses must not lose everything.
        const isEmptySpace = event.target === event.currentTarget;
        if (isEmptySpace && !isChoosing) useExplorerStore.getState().clear();
      }}
      {...pointerHandlers}
      className={cn(
        'relative min-h-full px-2 pb-10 outline-none select-none',
        '[--row-height:--spacing(7.5)] pointer-coarse:[--row-height:--spacing(10)]',
        cannotDrop && 'cursor-not-allowed',
      )}
    >
      <DropZone rows={rows} />
      {rows.map((row) => {
        const { id } = row.item;
        const isCurrent = id === currentId;
        const isSelected = selectedIds.has(id);
        return (
          <ExplorerItem
            key={id}
            row={row}
            isCurrent={isCurrent}
            isSelected={isSelected}
            showsSelection={isSelected && !(isCurrent && hidesSelection)}
            isTabStop={id === tabStopId}
            isChoosing={isChoosing}
            isDragged={draggedIds?.has(id) ?? false}
            hasFolders={hasFolders}
            onClick={click}
          />
        );
      })}
      <SelectionRectangle />
    </div>
  );
}

/** What is being moved, including the visible content of folders. Null while nothing is dragged. */
function useDraggedIds(rows: ExplorerRow[]): Set<string> | null {
  const items = useExplorerDragStore((s) => s.drag?.items);
  return useMemo(() => {
    if (!items) return null;
    const dragged = items.flatMap(({ id }) => {
      const span = subtreeSpan(rows, id);
      return span ? rows.slice(span.first, span.last + 1) : [];
    });
    return new Set(dragged.map(({ item }) => item.id));
  }, [items, rows]);
}
