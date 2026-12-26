import { create } from 'zustand';

interface SettingsDialogState {
  isOpen: boolean;
  setOpen(isOpen: boolean): void;
}

export const useSettingsDialogStore = create<SettingsDialogState>()((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
}));

export function openAssistantSettings(): void {
  useSettingsDialogStore.getState().setOpen(true);
}
