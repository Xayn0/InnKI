import { useRepositories } from '@/services/persistence';
import { selectOverallSaveStatus, useSessionStore } from '../sessions/sessionStore';

/** Says in plain words where the user's work is saved, and whether that works right now. */
export function useStorageStatus(): { label: string; isFailing: boolean } {
  const { mode } = useRepositories();
  const saveStatus = useSessionStore(selectOverallSaveStatus);

  if (saveStatus === 'failed') return { label: 'Not saved yet, retrying', isFailing: true };
  if (mode === 'local') return { label: 'Saved in this browser only', isFailing: false };
  return {
    label: saveStatus === 'saved' ? 'Synced to your account' : 'Syncing…',
    isFailing: false,
  };
}
