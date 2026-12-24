/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { contentSecurityPolicy } from './csp.config.ts';
import packageJson from './package.json' with { type: 'json' };
import { preloadFirstVisit } from './preload.config.ts';
import { pwaOptions } from './pwa.config.ts';

// GitHub Pages serves the app from /InnKI/; local dev serves from /.
const base = process.env.GITHUB_PAGES === 'true' ? '/InnKI/' : '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA(pwaOptions),
    preloadFirstVisit(),
    // Last, because it lists the scripts that the others have added.
    contentSecurityPolicy(),
  ],
  define: { __APP_VERSION__: JSON.stringify(packageJson.version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      // The app, and two plain documents next to it.
      input: ['index.html', 'privacy.html', 'terms.html'],
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
