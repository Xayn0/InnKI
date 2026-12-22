/** Keyboard navigation of the explorer, following the ARIA tree pattern. */
import { useRef, type KeyboardEvent } from 'react';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';

interface TreeKeyboardOptions {
  rows: ExplorerRow[];
  onActivate: (row: ExplorerRow) => void;
  onExpand: (folderId: string, expanded: boolean) => void;
}

/** Typing pauses longer than this start a new search. */
const TYPE_AHEAD_MS = 700;

export function useTreeKeyboard({ rows, onActivate, onExpand }: TreeKeyboardOptions) {
  const typed = useRef({ text: '', at: 0 });

  return (event: KeyboardEvent<HTMLElement>) => {
    const tree = event.currentTarget;
    const focusedId = (event.target as HTMLElement).dataset.itemId;
    const index = rows.findIndex(({ item }) => item.id === focusedId);
    const row = rows[index];
    if (!row || event.ctrlKey || event.metaKey || event.altKey) return;

    const focusRow = (target: ExplorerRow | undefined) => {
      if (target) focusItem(tree, target.item.id);
    };
    const { openDialog, startRenaming } = useUiStore.getState();

    const keys: Record<string, () => void> = {
      ArrowDown: () => focusRow(rows[index + 1]),
      ArrowUp: () => focusRow(rows[index - 1]),
      Home: () => focusRow(rows[0]),
      End: () => focusRow(rows.at(-1)),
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
      ' ': () => onActivate(row),
      F2: () => startRenaming({ itemId: row.item.id, place: 'explorer' }),
      Delete: () => openDialog({ type: 'delete', item: row.item }),
    };

    const run = keys[event.key];
    if (run) {
      event.preventDefault();
      run();
    } else if (event.key.length === 1) {
      const search = typed.current;
      const continues = event.timeStamp - search.at < TYPE_AHEAD_MS;
      search.text = (continues ? search.text : '') + event.key.toLowerCase();
      search.at = event.timeStamp;
      // A new search starts after the current row, so repeating a letter cycles through matches.
      const start = continues ? index : index + 1;
      const inOrder = [...rows.slice(start), ...rows.slice(0, start)];
      focusRow(inOrder.find(({ item }) => item.name.toLowerCase().startsWith(search.text)));
    }
  };
}

function focusItem(tree: HTMLElement, itemId: string): void {
  tree.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`)?.focus();
}
