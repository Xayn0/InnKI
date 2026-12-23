/**
 * Keyboard navigation of the explorer, following the ARIA tree pattern with multiple selection: plain
 * arrow keys only move the focus, Shift extends the selection, and Ctrl+Space adds or removes a row.
 * Ctrl+Z takes back the latest move, since the canvas does not get the keys that are pressed here.
 */
import type { KeyboardEvent } from 'react';
import { selectAll, selectRange, toggleSelected } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { selectedItems, selectForAction, useExplorerStore } from '../../state/explorerStore';
import { useUiStore } from '../../state/uiStore';
import { focusItem } from './explorerSurface';
import { useTypeAhead } from './useTypeAhead';

interface TreeKeyboardOptions {
  rows: ExplorerRow[];
  onActivate: (row: ExplorerRow) => void;
  onExpand: (folderId: string, expanded: boolean) => void;
}

export function useTreeKeyboard({ rows, onActivate, onExpand }: TreeKeyboardOptions) {
  const findByTyping = useTypeAhead(rows);

  return (event: KeyboardEvent<HTMLElement>) => {
    const tree = event.currentTarget;
    const target = event.target as HTMLElement;
    // The menus of the rows are elsewhere in the document, but React passes their events on.
    if (!tree.contains(target)) return;
    // The focus is on the tree itself after a click on the empty space, which leaves no row.
    const index = rows.findIndex(({ item }) => item.id === target.dataset.itemId);
    const row = rows[index];
    if (!row && target !== tree) return;

    const { selection, isChoosing, undoMove, select, clear } = useExplorerStore.getState();
    const focusRow = (next: ExplorerRow | undefined) => {
      if (next) focusItem(tree, next.item.id);
    };
    const handle = (run: () => void) => {
      event.preventDefault();
      run();
    };

    if (event.key === 'Escape') {
      // With nothing to clear, Escape closes the drawer that the explorer may be in.
      if (isChoosing || selection.ids.size > 0) handle(clear);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key.toLowerCase() === 'a') handle(() => select(selectAll(rows)));
      const isUndo = event.key.toLowerCase() === 'z' && !event.shiftKey;
      if (isUndo && undoMove) handle(undoMove);
      if (event.key === ' ' && row) handle(() => select(toggleSelected(selection, row.item.id)));
      return;
    }
    if (event.altKey) return;

    const destinations: Record<string, ExplorerRow | undefined> = {
      ArrowDown: rows[index + 1],
      ArrowUp: rows[index - 1],
      Home: rows[0],
      End: rows.at(-1),
    };
    if (event.key in destinations) {
      const next = destinations[event.key];
      return handle(() => {
        if (event.shiftKey && row && next) {
          // A range starts where the user is, unless they are extending one.
          const { id } = row.item;
          const anchorId = selection.ids.has(id) ? selection.anchorId : id;
          select(selectRange(rows, anchorId, next.item.id));
        }
        focusRow(next);
      });
    }
    if (event.key === 'Delete') {
      const items = row ? selectForAction(row.item) : selectedItems();
      if (items.length > 0) {
        handle(() => useUiStore.getState().openDialog({ type: 'delete', items }));
      }
      return;
    }
    if (!row) return;

    const keys: Record<string, () => void> = {
      ArrowRight: () => {
        if (row.expanded === false) onExpand(row.item.id, true);
        else if (row.expanded && rows[index + 1]?.item.parentId === row.item.id) {
          focusRow(rows[index + 1]);
        }
      },
      ArrowLeft: () => {
        if (row.expanded) onExpand(row.item.id, false);
        else focusRow(rows.find(({ item }) => item.id === row.item.parentId));
      },
      Enter: () => onActivate(row),
      ' ': () => (isChoosing ? select(toggleSelected(selection, row.item.id)) : onActivate(row)),
      F2: () => useUiStore.getState().startRenaming({ itemId: row.item.id, place: 'explorer' }),
    };

    const run = keys[event.key];
    if (run) {
      handle(run);
    } else if (event.key.length === 1) {
      focusRow(findByTyping(event.key, event.timeStamp, index));
    }
  };
}
