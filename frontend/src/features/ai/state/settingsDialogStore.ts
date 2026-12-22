import { create } from 'zustand';

/** The assistant's settings can be opened from the panel, from error messages and from hints. */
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
