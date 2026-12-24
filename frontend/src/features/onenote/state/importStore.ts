/** Tracks an active OneNote import so the dialog and drop-toasts stay in sync and cancellable. */
import { create } from 'zustand';
import type { ImportProgress } from '../model/types';

interface OneNoteImportState {
  status: 'idle' | 'running';
  fileName: string | null;
  progress: ImportProgress | null;
  controller: AbortController | null;
  begin(fileName: string): AbortController;
  setProgress(progress: ImportProgress): void;
  cancel(): void;
  finish(): void;
}

export const useOneNoteImportStore = create<OneNoteImportState>()((set, get) => ({
  status: 'idle',
  fileName: null,
  progress: null,
  controller: null,

  begin: (fileName) => {
    const controller = new AbortController();
    set({
      status: 'running',
      fileName,
      progress: {
        phase: 'loading',
        message: `Starting import of “${fileName}”…`,
        done: 0,
        total: 1,
      },
      controller,
    });
    return controller;
  },

  setProgress: (progress) => set({ progress }),

  cancel: () => {
    get().controller?.abort();
  },

  finish: () => set({ status: 'idle', fileName: null, progress: null, controller: null }),
}));
