/** Assistant preferences, saved in this browser. Never put keys here (see connectionStore). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AgentMode } from '../protocol';

export const AUTO_MODEL = 'auto';

interface SettingsState {
  /** A model id from the server's list, or "auto". */
  model: string;
  mode: AgentMode;
  /** Put new content on the canvas without asking first. Edits and erasures still ask. */
  autoAccept: boolean;
  setModel(model: string): void;
  setMode(mode: AgentMode): void;
  setAutoAccept(autoAccept: boolean): void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      model: AUTO_MODEL,
      mode: 'agent',
      autoAccept: false,
      setModel: (model) => set({ model }),
      setMode: (mode) => set({ mode }),
      setAutoAccept: (autoAccept) => set({ autoAccept }),
    }),
    { name: 'innki.assistant', version: 1 },
  ),
);
