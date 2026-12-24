/** The import that is running, for the dialog. It goes on when the dialog is closed. */
import { create } from 'zustand';
import type { ImportProgress } from '../worker/protocol';

interface ImportState {
  running: { progress: ImportProgress; cancel: () => void } | null;
}

export const useImportStore = create<ImportState>(() => ({ running: null }));
