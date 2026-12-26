import { completeOpenRouterConnection } from '@/features/ai';
import { completeAuthReturn } from '@/features/auth';
import { installRasterProviders } from '@/features/pdf';
import { watchSystemTheme } from '@/features/workspace';
import { getRepositories } from '@/services/persistence';
import { followVisibleViewport } from '@/shared/lib/followVisibleViewport';
import { offerUpdates } from './offerUpdates';

export function boot(): void {
  watchSystemTheme();
  followVisibleViewport();
  installRasterProviders(() => getRepositories().assets);

  void completeAuthReturn();
  void completeOpenRouterConnection();
  offerUpdates();
}
