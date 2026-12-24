/** Assistant preferences, saved in this browser. Never put keys here (see connectionStore). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import type { AgentMode, AnswerStyle, CanvasContext } from '../protocol';

export const AUTO_MODEL = 'auto';

interface SettingsState {
  /** A model id from the server's list, or "auto". */
  model: string;
  mode: AgentMode;
  /** What the AI is shown when nothing is selected. A lasso selection always comes first. */
  scope: CanvasContext['scope'];
  answerStyle: AnswerStyle;
  /** Put new content on the canvas without asking first. Edits and erasures still ask. */
  autoAccept: boolean;
  setModel(model: string): void;
  setMode(mode: AgentMode): void;
  setScope(scope: CanvasContext['scope']): void;
  setAnswerStyle(answerStyle: AnswerStyle): void;
  setAutoAccept(autoAccept: boolean): void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      model: AUTO_MODEL,
      mode: 'agent',
      scope: 'visible',
      answerStyle: 'handwriting',
      autoAccept: false,
      setModel: (model) => set({ model }),
      setMode: (mode) => set({ mode }),
      setScope: (scope) => set({ scope }),
      setAnswerStyle: (answerStyle) => set({ answerStyle }),
      setAutoAccept: (autoAccept) => set({ autoAccept }),
    }),
    { name: 'innki.assistant', version: 1, storage: quietStorage },
  ),
);
