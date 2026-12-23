/**
 * What everyone is told once per browser before their first question: where it goes. Every way of asking
 * passes through `afterNotice`.
 */
import { create } from 'zustand';
import { readStorage, writeStorage } from '@/shared/lib/storage';
import { ownModelProvider } from '../lib/providers';
import { isClaude } from './modelStore';
import { useSettingsStore } from './settingsStore';

const STORAGE_KEY = 'innki.assistant-notice';
/** Raise it when the notice says something new, so that everyone sees it again. */
const NOTICE_VERSION = '1';

interface NoticeState {
  isRead: boolean;
  /** Asks the question that waits for the user to read the notice. Null while none does. */
  waiting: (() => void) | null;
}

export const useNoticeStore = create<NoticeState>()(() => ({
  isRead: readStorage(STORAGE_KEY) === NOTICE_VERSION,
  waiting: null,
}));

/** Runs `ask` right away, or once the user has read the notice. If they cancel, it never runs. */
export function afterNotice(ask: () => void): void {
  if (useNoticeStore.getState().isRead || runsOnOwnAccount(useSettingsStore.getState().model))
    ask();
  else useNoticeStore.setState({ waiting: ask });
}

/** Asks the waiting question. */
export function continueAfterNotice(): void {
  const { waiting } = useNoticeStore.getState();
  writeStorage(STORAGE_KEY, NOTICE_VERSION);
  useNoticeStore.setState({ isRead: true, waiting: null });
  waiting?.();
}

export function cancelNotice(): void {
  useNoticeStore.setState({ waiting: null });
}

/**
 * Whether only an AI account of the user can answer. "Auto" and the free model do not count, even with
 * an account connected: when that one cannot answer, InnKI's accounts do.
 */
function runsOnOwnAccount(model: string): boolean {
  return ownModelProvider(model) !== null || isClaude(model);
}
