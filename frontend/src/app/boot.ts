/** One-time setup that connects the features to each other. Runs before the first render. */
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
  // Both do nothing unless the user is just coming back to the page. The first one takes its code out of
  // the address right away, so the second one never sees it.
  void completeAuthReturn();
  void completeOpenRouterConnection();
  offerUpdates();
}
