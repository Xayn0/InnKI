import { useLayoutEffect, useRef, useState, type FocusEvent, type RefObject } from 'react';
import { closestRemainingId } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';
import { focusItem } from './explorerSurface';

const TEMPORARY_FOCUS = '[role=menu], [role=dialog]';

export function useRowFocus(treeRef: RefObject<HTMLElement | null>, rows: ExplorerRow[]) {
  const [lastFocusedId, setLastFocusedId] = useState<string | null>(null);

  const focusedIdRef = useRef<string | null>(null);
  const previousRowsRef = useRef(rows);

  const isDialogOpen = useUiStore((s) => s.dialog !== null);

  useLayoutEffect(() => {
    const previousRows = previousRowsRef.current;
    previousRowsRef.current = rows;
    const focusedId = focusedIdRef.current;
    if (focusedId === null || !treeRef.current || document.activeElement !== document.body) return;
    const nextId = closestRemainingId(previousRows, rows, focusedId);

    if (nextId !== null) focusItem(treeRef.current, nextId, { preventScroll: true });
  }, [treeRef, rows, isDialogOpen]);

  return {
    lastFocusedId,
    focusHandlers: {
      onFocus: ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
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
