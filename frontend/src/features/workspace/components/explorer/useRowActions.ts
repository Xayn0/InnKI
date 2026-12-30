import { useCallback, type MouseEvent, type RefCallback } from 'react';
import {
  addToSelection,
  followOpenDocument,
  selectOnly,
  selectRange,
  toggleSelected,
} from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { selectFocusedDocumentId, useEditorStore } from '../../state/editorStore';
import { useExplorerStore } from '../../state/explorerStore';
import { openInEditor } from '../../state/navigation';
import { usePanelStore } from '../../state/panelStore';

export function useRowActions(rows: ExplorerRow[]) {
  const followRef = useCallback<RefCallback<HTMLElement>>((node) => {
    if (!node) return;
    return useEditorStore.subscribe((state, previous) => {
      const { selection, select } = useExplorerStore.getState();
      const previousId = selectFocusedDocumentId(previous);
      select(followOpenDocument(selection, previousId, selectFocusedDocumentId(state)));
    });
  }, []);

  const activate = useCallback(({ item, expanded }: ExplorerRow) => {
    useExplorerStore.getState().select(selectOnly(item.id));
    if (item.type === 'folder') usePanelStore.getState().setFolderExpanded(item.id, !expanded);
    else openInEditor(item.id);
  }, []);

  const click = useCallback(
    (event: MouseEvent, row: ExplorerRow) => {
      const { selection, isChoosing, select } = useExplorerStore.getState();
      const { id } = row.item;
      const isAdding = event.ctrlKey || event.metaKey;
      if (event.shiftKey) {
        const openId = selectFocusedDocumentId(useEditorStore.getState());
        const range = selectRange(rows, selection.anchorId ?? openId, id);
        select(isAdding ? addToSelection(selection, range) : range);
      } else if (isAdding || isChoosing) {
        select(toggleSelected(selection, id));
      } else {
        activate(row);
      }
    },
    [rows, activate],
  );

  return { activate, click, followRef };
}
