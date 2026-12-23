/**
 * End-to-end tests. They run against the production build under /InnKI/, as on GitHub Pages, with a
 * stubbed agent API (e2e/support/agentApi.ts) and Supabase (e2e/support/supabase.ts). No account or key
 * is needed.
 */
import { defineConfig, devices } from '@playwright/test';
import { API_URL } from './e2e/support/agentApi.ts';
import { SUPABASE_URL } from './e2e/support/supabase.ts';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const APP_URL = `http://localhost:${PORT}/InnKI/`;
const OUT_DIR = 'node_modules/.cache/e2e-app';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    // A tablet in landscape.
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    baseURL: APP_URL,
    // Requests that go through a service worker cannot be stubbed. Only pwa.spec.ts allows it.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite build --outDir ${OUT_DIR} --logLevel warn && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`,
    url: APP_URL,
    env: {
      GITHUB_PAGES: 'true',
      VITE_API_BASE_URL: API_URL,
      VITE_SUPABASE_URL: SUPABASE_URL,
      VITE_SUPABASE_ANON_KEY: 'publishable-key',
    },
  },
});
