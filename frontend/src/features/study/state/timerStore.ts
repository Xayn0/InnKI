import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage, readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';
import { parseTimer, type Timer } from '../model/timer';

export const TIMER_KEY = 'innki.timer';

interface TimerState {
  timer: Timer | null;
  isPopoverOpen: boolean;
}

export const useTimerStore = create<TimerState>(() => ({ timer: null, isPopoverOpen: false }));

export function getTimer(): Timer | null {
  return useTimerStore.getState().timer;
}

export function setTimer(timer: Timer | null, { isStored = true } = {}): void {
  useTimerStore.setState({ timer });
  if (!isStored) return;
  if (timer) writeStorage(TIMER_KEY, JSON.stringify(timer));
  else removeStorage(TIMER_KEY);
}

export function requestTimerPopoverOpen(): void {
  useTimerStore.setState({ isPopoverOpen: true });
}

export function setTimerPopoverOpen(isPopoverOpen: boolean): void {
  useTimerStore.setState({ isPopoverOpen });
}

export function adoptStoredTimer(): void {
  useTimerStore.setState({ timer: parseTimer(readStorage(TIMER_KEY)) });
}

interface SoundState {
  isSoundOn: boolean;
  setSoundOn(isSoundOn: boolean): void;
}

export const useSoundStore = create<SoundState>()(
  persist((set) => ({ isSoundOn: true, setSoundOn: (isSoundOn) => set({ isSoundOn }) }), {
    name: 'innki.timer-sound',
    storage: quietStorage,
  }),
);
