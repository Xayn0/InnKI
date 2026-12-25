/**
 * What is selected in the explorer, and which of its menus is open. The rules for selecting are in
 * `model/explorerSelection`.
 *
 * Only visible rows count as selected. Whoever closes a folder must not delete what they no longer
 * see, so read the selection through `selectedItems`.
 */
import { create } from 'zustand';
import {
  addToSelection,
  NO_SELECTION,
  selectOnly,
  type Selection,
} from '../model/explorerSelection';
import type { ExplorerRow, LibraryItem } from '../model/library';
import { topmostItems } from '../model/moving';
import { notebookRows } from '../model/notebooks';
import { useLibraryStore } from './libraryStore';
import { usePanelStore } from './panelStore';
import { usePlaceStore } from './placeStore';

interface ExplorerState {
  selection: Selection;
  /** While true, a tap chooses an item instead of opening it. For touch, which has no Ctrl key. */
  isChoosing: boolean;
  openMenu: { itemId: string; kind: 'context' | 'more' } | null;
  /** Puts back what was moved last, for Ctrl+Z. */
  undoMove: (() => void) | null;
  select(selection: Selection): void;
  startChoosing(): void;
  /** Ends choosing with nothing selected. */
  clear(): void;
}

export const useExplorerStore = create<ExplorerState>()((set) => ({
  selection: NO_SELECTION,
  isChoosing: false,
  openMenu: null,
  undoMove: null,
  select: (selection) => set({ selection }),
  startChoosing: () => set({ isChoosing: true }),
  clear: () => set({ selection: NO_SELECTION, isChoosing: false }),
}));

/** The rows of the explorer, for code outside of React. */
export function visibleRows(): ExplorerRow[] {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId === null) return [];
  const { folders, documents } = useLibraryStore.getState();
  const expanded = new Set(usePanelStore.getState().expandedFolders);
  return notebookRows(notebookId, folders, documents, expanded);
}

/** What an action on the selection applies to. Folders stand for everything inside them. */
export function selectedItems(): LibraryItem[] {
  const { ids } = useExplorerStore.getState().selection;
  const items = visibleRows().flatMap(({ item }) => (ids.has(item.id) ? [item] : []));
  return topmostItems(items, useLibraryStore.getState().folders);
}

/**
 * What an action that starts at an item applies to: the whole selection if the item belongs to it,
 * and otherwise the item alone, which is selected instead.
 */
export function selectForAction(item: LibraryItem): LibraryItem[] {
  const { selection, isChoosing, select } = useExplorerStore.getState();
  if (!selection.ids.has(item.id)) {
    const only = selectOnly(item.id);
    select(isChoosing ? addToSelection(selection, only) : only);
  }
  return selectedItems();
}
