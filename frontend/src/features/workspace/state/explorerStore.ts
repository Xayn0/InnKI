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

  isChoosing: boolean;
  openMenu: { itemId: string; kind: 'context' | 'more' } | null;

  undoMove: (() => void) | null;
  select(selection: Selection): void;
  startChoosing(): void;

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

export function visibleRows(): ExplorerRow[] {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId === null) return [];
  const { folders, documents } = useLibraryStore.getState();
  const expanded = new Set(usePanelStore.getState().expandedFolders);
  return notebookRows(notebookId, folders, documents, expanded);
}

export function selectedItems(): LibraryItem[] {
  const { ids } = useExplorerStore.getState().selection;
  const items = visibleRows().flatMap(({ item }) => (ids.has(item.id) ? [item] : []));
  return topmostItems(items, useLibraryStore.getState().folders);
}

export function selectForAction(item: LibraryItem): LibraryItem[] {
  const { selection, isChoosing, select } = useExplorerStore.getState();
  if (!selection.ids.has(item.id)) {
    const only = selectOnly(item.id);
    select(isChoosing ? addToSelection(selection, only) : only);
  }
  return selectedItems();
}
