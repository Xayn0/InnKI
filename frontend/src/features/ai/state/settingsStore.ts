import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import type { AgentMode, AnswerStyle, CanvasContext } from '../protocol';

export const AUTO_MODEL = 'auto';

interface SettingsState {
  model: string;
  mode: AgentMode;

  scope: CanvasContext['scope'];
  answerStyle: AnswerStyle;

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
