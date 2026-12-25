/**
 * The running timer, shared by all windows of this browser through localStorage. It also survives a
 * reload there. `state/studyClock` moves it forward.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage, readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';
import { parseTimer, type Timer } from '../model/timer';

export const TIMER_KEY = 'innki.timer';

export const useTimerStore = create<{ timer: Timer | null }>(() => ({ timer: null }));

export function getTimer(): Timer | null {
  return useTimerStore.getState().timer;
}

export function setTimer(timer: Timer | null, { isStored = true } = {}): void {
  useTimerStore.setState({ timer });
  if (!isStored) return;
  if (timer) writeStorage(TIMER_KEY, JSON.stringify(timer));
  else removeStorage(TIMER_KEY);
}

/** Takes over what another window, or this page before a reload, has stored. */
export function adoptStoredTimer(): void {
  useTimerStore.setState({ timer: parseTimer(readStorage(TIMER_KEY)) });
}

interface SoundState {
  isSoundOn: boolean;
  setSoundOn(isSoundOn: boolean): void;
}

/** Whether a soft bell says that a break begins or ends. */
export const useSoundStore = create<SoundState>()(
  persist((set) => ({ isSoundOn: true, setSoundOn: (isSoundOn) => set({ isSoundOn }) }), {
    name: 'innki.timer-sound',
    storage: quietStorage,
  }),
);
