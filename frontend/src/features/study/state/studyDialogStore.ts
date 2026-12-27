import { create } from 'zustand';
import type { StudySession } from '@/services/persistence';

export type StudyDialog =
  | { type: 'book'; day?: Date; notebookId?: string; basis?: StudySession; isCopy?: boolean }
  | { type: 'session'; sessionId: string }
  | { type: 'review'; sessionId: string }
  | { type: 'performance-review'; reportId?: string };

interface StudyDialogState {
  dialog: StudyDialog | null;
  open(dialog: StudyDialog): void;
  close(): void;
}

export const useStudyDialogStore = create<StudyDialogState>()((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

export function openStudyDialog(dialog: StudyDialog): void {
  useStudyDialogStore.getState().open(dialog);
}
