import { create } from 'zustand';
import type { OtherNote } from '@/features/ai';
import type { LibraryItem } from '../model/library';

export type SettingsSection = 'appearance' | 'pen' | 'assistant' | 'account' | 'shortcuts';

export type WorkspaceDialog =
  | { type: 'command-palette' }
  | { type: 'quick-open' }
  | { type: 'settings'; section: SettingsSection }
  | { type: 'sign-in' }
  | { type: 'sign-out-unsaved'; place: 'here' | 'everywhere' }
  | { type: 'delete'; items: LibraryItem[]; whyForGood?: string }
  | { type: 'move'; items: LibraryItem[] }
  | { type: 'name-notebook'; notebookId?: string }
  | { type: 'version-history'; documentId: string }
  | { type: 'recently-deleted' }
  | { type: 'import-onenote'; folderId: string | null }
  | {
      type: 'choose-note';
      notes: readonly OtherNote[];
      onChoose: (note: OtherNote | null) => void;
    };

export interface Renaming {
  itemId: string;
  place: 'explorer' | 'tab';
}

interface UiState {
  dialog: WorkspaceDialog | null;
  renaming: Renaming | null;
  openDialog(dialog: WorkspaceDialog): void;
  closeDialog(): void;
  startRenaming(renaming: Renaming): void;
  stopRenaming(): void;
}

export const useUiStore = create<UiState>()((set) => ({
  dialog: null,
  renaming: null,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),

  startRenaming: (renaming) => queueMicrotask(() => set({ renaming })),
  stopRenaming: () => set({ renaming: null }),
}));
