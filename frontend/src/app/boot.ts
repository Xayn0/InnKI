/** One-time setup that connects the features to each other. Runs before the first render. */
import { completeOpenRouterConnection } from '@/features/ai';
import { installRasterProviders } from '@/features/pdf';
import { watchSystemTheme } from '@/features/workspace';
import { getRepositories } from '@/services/persistence';
import { offerUpdates } from './offerUpdates';

export function boot(): void {
  watchSystemTheme();
  installRasterProviders(() => getRepositories().assets);
  // Does nothing unless the user is just returning from connecting their OpenRouter account.
  void completeOpenRouterConnection();
  offerUpdates();
}
