import { useEffect } from 'react';
import { finishFollowUp, useAuthReturnStore } from '@/features/auth';
import { toast } from '@/shared/ui';
import { useUiStore } from '../state/uiStore';

export function useReturnToSettings(isReady: boolean): void {
  const isBack = useAuthReturnStore((s) => s.followUp?.type === 'back-to-settings');
  useEffect(() => {
    if (!isReady || !isBack) return;
    finishFollowUp();
    useUiStore.getState().openDialog({ type: 'settings', section: 'account' });
    toast.success('You signed in again', { description: 'Go on where you left off.' });
  }, [isReady, isBack]);
}
