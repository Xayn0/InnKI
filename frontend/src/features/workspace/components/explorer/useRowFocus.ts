import { useCallback, useRef, useState, type FocusEvent, type RefCallback } from 'react';
import { closestRemainingId } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';
import { focusItem } from './explorerSurface';

const TEMPORARY_FOCUS = '[role=menu], [role=dialog]';

export function useRowFocus(rows: ExplorerRow[]) {
  const [lastFocusedId, setLastFocusedId] = useState<string | null>(null);

  const focusedIdRef = useRef<string | null>(null);
  const previousRowsRef = useRef(rows);

  const isDialogOpen = useUiStore((s) => s.dialog !== null);

  const focusRef = useCallback<RefCallback<HTMLElement>>(
    (tree) => {
      if (!tree || isDialogOpen) return;
      const previousRows = previousRowsRef.current;
      previousRowsRef.current = rows;
      const focusedId = focusedIdRef.current;
      if (focusedId === null || document.activeElement !== document.body) return;
      const nextId = closestRemainingId(previousRows, rows, focusedId);

      if (nextId !== null) focusItem(tree, nextId, { preventScroll: true });
    },
    [rows, isDialogOpen],
  );

  return {
    lastFocusedId,
    focusRef,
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
