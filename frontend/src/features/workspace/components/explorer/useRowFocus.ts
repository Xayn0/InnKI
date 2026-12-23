/**
 * Remembers the row with the focus. If that row goes away, because it was deleted or moved into a
 * closed folder, the focus goes to the next one. After a dialog, it returns to the row. Otherwise the
 * keyboard would leave the explorer.
 */
import { useLayoutEffect, useRef, useState, type FocusEvent, type RefObject } from 'react';
import { closestRemainingId } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';
import { focusItem } from './explorerSurface';

/** They take the focus only until they close. */
const TEMPORARY_FOCUS = '[role=menu], [role=dialog]';

export function useRowFocus(treeRef: RefObject<HTMLElement | null>, rows: ExplorerRow[]) {
  const [lastFocusedId, setLastFocusedId] = useState<string | null>(null);
  /** Null as soon as the user works somewhere else. */
  const focusedIdRef = useRef<string | null>(null);
  const previousRowsRef = useRef(rows);

  const isDialogOpen = useUiStore((s) => s.dialog !== null);

  useLayoutEffect(() => {
    const previousRows = previousRowsRef.current;
    previousRowsRef.current = rows;
    const focusedId = focusedIdRef.current;
    if (focusedId === null || !treeRef.current || document.activeElement !== document.body) return;
    const nextId = closestRemainingId(previousRows, rows, focusedId);
    // The list stays where it is, since the user may be looking at another part of it.
    if (nextId !== null) focusItem(treeRef.current, nextId, { preventScroll: true });
  }, [treeRef, rows, isDialogOpen]);

  return {
    lastFocusedId,
    focusHandlers: {
      onFocus: ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
        // The menus of the rows are elsewhere in the document, but React passes their events on.
        if (!currentTarget.contains(target)) return;
        const row = target.closest<HTMLElement>('[data-item-id]');
        focusedIdRef.current = row?.dataset.itemId ?? null;
        setLastFocusedId(focusedIdRef.current);
      },
      onBlur: ({ currentTarget, target, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(target) || relatedTarget?.closest(TEMPORARY_FOCUS)) return;
        focusedIdRef.current = null;
      },
    },
  };
}
