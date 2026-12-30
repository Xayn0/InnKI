import { completeOpenRouterConnection } from '@/features/ai';
import { authStore, completeAuthReturn } from '@/features/auth';
import { installRasterProviders } from '@/features/pdf';
import { startWorkspace, watchSystemTheme } from '@/features/workspace';
import { getRepositories } from '@/services/persistence';
import { followVisibleViewport } from '@/shared/lib/followVisibleViewport';
import { offerUpdates } from './offerUpdates';

export function boot(): void {
  watchSystemTheme();
  followVisibleViewport();
  installRasterProviders(() => getRepositories().assets);

  void completeAuthReturn();
  void completeOpenRouterConnection();
  startWorkspaceWhenAuthIsKnown();
  offerUpdates();
}

function startWorkspaceWhenAuthIsKnown(): void {
  if (authStore.getState().status !== 'loading') {
    startWorkspace();
    return;
  }
  const stop = authStore.subscribe(({ status }) => {
    if (status === 'loading') return;
    stop();
    startWorkspace();
  });
}
