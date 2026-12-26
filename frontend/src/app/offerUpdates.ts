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

function checkOnReturn(registration: ServiceWorkerRegistration): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
