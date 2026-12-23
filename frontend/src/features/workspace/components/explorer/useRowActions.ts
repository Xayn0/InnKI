import { useCallback, useEffect, type MouseEvent } from 'react';
import { openInEditor } from '../../actions/libraryActions';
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
import { usePanelStore } from '../../state/panelStore';

/** What a click on a row does: opening it, or with Ctrl, Command or Shift changing the selection. */
export function useRowActions(rows: ExplorerRow[]) {
  useSelectionOfOpenDocument();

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

  return { activate, click };
}

/** While only the open document is selected, the selection follows the tabs. */
function useSelectionOfOpenDocument(): void {
  useEffect(
    () =>
      useEditorStore.subscribe((state, previous) => {
        const { selection, select } = useExplorerStore.getState();
        const previousId = selectFocusedDocumentId(previous);
        select(followOpenDocument(selection, previousId, selectFocusedDocumentId(state)));
      }),
    [],
  );
}
