import { defineConfig, devices } from '@playwright/test';
import { API_URL } from './e2e/support/agentApi.ts';
import { SUPABASE_URL } from './e2e/support/supabase.ts';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const APP_URL = `http://localhost:${PORT}/InnKI/`;
const OUT_DIR = 'node_modules/.cache/e2e-app';

const TABLET = { viewport: { width: 1180, height: 820 }, hasTouch: true };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: APP_URL,

    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...TABLET } },

    {
      name: 'webkit',

      testIgnore: ['account.spec.ts', 'notice.spec.ts', 'placement.spec.ts'],
      timeout: 60_000,
      use: {
        ...devices['Desktop Safari'],
        ...TABLET,

        deviceScaleFactor: 1,
        trace: 'off',
        screenshot: 'only-on-failure',
      },
    },

    ...(process.env.E2E_FIREFOX
      ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'], ...TABLET } }]
      : []),
  ],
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
