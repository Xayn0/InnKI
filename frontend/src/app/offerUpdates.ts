/**
 * Installs the service worker, which makes the app work offline, and offers new versions of the
 * app. It never reloads by itself: someone may be in the middle of a drawing.
 */
import { registerSW } from 'virtual:pwa-register';
import { saveOpenDocuments } from '@/features/workspace';
import { toast } from '@/shared/ui';

export function offerUpdates(): void {
  keepFontsOfFirstVisit();
  const activateUpdate = registerSW({
    onNeedRefresh: () => {
      toast.info('A new version of InnKI is ready', {
        id: 'app-update',
        duration: Infinity,
        action: {
          label: 'Reload',
          onClick: () => void saveOpenDocuments().then(() => activateUpdate()),
        },
      });
    },
    onRegisteredSW: (_url, registration) => {
      if (registration) checkOnReturn(registration);
    },
  });
}

/**
 * On the first visit, the math fonts of the example load before the service worker is there to keep
 * them. Asking for them once more stores them. They come from the browser's cache.
 */
function keepFontsOfFirstVisit(): void {
  navigator.serviceWorker?.addEventListener(
    'controllerchange',
    () => {
      const fonts = performance
        .getEntriesByType('resource')
        .filter(({ name }) => name.endsWith('.woff2'));
      for (const { name } of fonts) fetch(name).catch(() => {});
    },
    { once: true },
  );
}

/** Browsers look for a new version on page loads only, and an installed app stays open for days. */
function checkOnReturn(registration: ServiceWorkerRegistration): void {
  document.addEventListener('visibilitychange', () => {
    // Fails without a network. The next return tries again.
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
