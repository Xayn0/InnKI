import { create } from 'zustand';
import type { ImportProgress } from '../worker/protocol';

interface ImportState {
  running: { progress: ImportProgress; cancel: () => void } | null;
}

export const useImportStore = create<ImportState>(() => ({ running: null }));
