import { create } from 'zustand';
import { readStorage, writeStorage } from '@/shared/lib/storage';
import { ownModelProvider } from '../lib/providers';
import { isClaude } from './modelStore';
import { useSettingsStore } from './settingsStore';

const STORAGE_KEY = 'innki.assistant-notice';

const NOTICE_VERSION = '2';

interface NoticeState {
  isRead: boolean;

  waiting: (() => void) | null;
}

export const useNoticeStore = create<NoticeState>()(() => ({
  isRead: readStorage(STORAGE_KEY) === NOTICE_VERSION,
  waiting: null,
}));

export function afterNotice(ask: () => void): void {
  if (useNoticeStore.getState().isRead || runsOnOwnAccount(useSettingsStore.getState().model))
    ask();
  else useNoticeStore.setState({ waiting: ask });
}

export function continueAfterNotice(): void {
  const { waiting } = useNoticeStore.getState();
  writeStorage(STORAGE_KEY, NOTICE_VERSION);
  useNoticeStore.setState({ isRead: true, waiting: null });
  waiting?.();
}

export function cancelNotice(): void {
  useNoticeStore.setState({ waiting: null });
}

function runsOnOwnAccount(model: string): boolean {
  return ownModelProvider(model) !== null || isClaude(model);
}
