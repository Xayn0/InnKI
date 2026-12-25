/** Short-lived UI state that several parts of the workspace need: the open dialog and renaming. */
import { create } from 'zustand';
import type { OtherNote } from '@/features/ai';
import type { LibraryItem } from '../model/library';

export type SettingsSection = 'appearance' | 'pen' | 'assistant' | 'account' | 'shortcuts';

/** Only one dialog is open at a time, so opening another one replaces it. */
export type WorkspaceDialog =
  | { type: 'command-palette' }
  | { type: 'quick-open' }
  | { type: 'settings'; section: SettingsSection }
  | { type: 'sign-in' }
  | { type: 'sign-out-unsaved'; place: 'here' | 'everywhere' }
  /** `whyForGood` says why the items cannot go to Recently deleted, if that is so. */
  | { type: 'delete'; items: LibraryItem[]; whyForGood?: string }
  | { type: 'move'; items: LibraryItem[] }
  /** Without an id for a new notebook, otherwise to rename one. */
  | { type: 'name-notebook'; notebookId?: string }
  | { type: 'version-history'; documentId: string }
  | { type: 'recently-deleted' }
  | { type: 'import-onenote'; folderId: string | null }
  | {
      type: 'choose-note';
      notes: readonly OtherNote[];
      onChoose: (note: OtherNote | null) => void;
    };

/** Which name is being edited in place, and where its text field appears. */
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
  // Menus run their action while they still hold the focus. A moment later they have let go of it,
  // and the name field can take it.
  startRenaming: (renaming) => queueMicrotask(() => set({ renaming })),
  stopRenaming: () => set({ renaming: null }),
}));
