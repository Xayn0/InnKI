import { useEffect } from 'react';
import { finishFollowUp, useAuthReturnStore } from '@/features/auth';
import { toast } from '@/shared/ui';
import { useUiStore } from '../state/uiStore';

/**
 * Some changes to the account need a new sign-in, which leads to Google and back. This opens the
 * settings again where the user left them, once the documents are loaded.
 */
export function useReturnToSettings(isReady: boolean): void {
  const isBack = useAuthReturnStore((s) => s.followUp?.type === 'back-to-settings');
  useEffect(() => {
    if (!isReady || !isBack) return;
    finishFollowUp();
    useUiStore.getState().openDialog({ type: 'settings', section: 'account' });
    toast.success('You signed in again', { description: 'Go on where you left off.' });
  }, [isReady, isBack]);
}
