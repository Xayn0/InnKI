/**
 * The installable app: its manifest, and what the service worker keeps for offline use.
 *
 * The app shell is downloaded up front, so InnKI starts without a network. The PDF engine and the
 * math fonts are large and not everyone needs them, so they are kept from their first use on.
 * Requests to our API and to Supabase match no rule, so the service worker never touches them.
 */
import type { VitePWAOptions } from 'vite-plugin-pwa';

export const pwaOptions: Partial<VitePWAOptions> = {
  // A new version waits until the user agrees to reload, see src/app/offerUpdates.ts.
  registerType: 'prompt',
  injectRegister: false,
  manifest: {
    name: 'InnKI',
    short_name: 'InnKI',
    description: 'An AI scratchpad for thinking on paper.',
    display: 'standalone',
    orientation: 'any',
    // The light and dark surface colors take over once the app runs, see themeStore.ts.
    theme_color: '#ffffff',
    background_color: '#ffffff',
    categories: ['education', 'productivity'],
    file_handlers: [
      {
        action: './',
        accept: { 'application/vnd.innki+zip': ['.innki'] },
      },
    ],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: 'icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg}'],
    // Large parts that many people never need. They are kept once they have been used.
    globIgnores: [
      'pdfjs/**',
      'onenote/**',
      'assets/pdf-*.js',
      'assets/runExport-*.js',
      'assets/onenoteWorker-*.js',
      'assets/importOneNoteFiles-*.js',
      'assets/OneNoteImportDialog-*.js',
    ],
    cleanupOutdatedCaches: true,
    // Lets the very first visit already keep what it loads from here on.
    clientsClaim: true,
    runtimeCaching: [
      {
        // Their names contain a hash of the content, so a stored copy is never outdated.
        urlPattern: /\/assets\/(pdf[-.].*\.m?js|runExport-.*\.js|KaTeX_.*\.woff2)$/,
        handler: 'CacheFirst',
        options: {
          cacheName: 'pdf-engine-and-fonts',
          expiration: { maxEntries: 60 },
          // A font requested by a stylesheet and one requested by a script are the same file.
          matchOptions: { ignoreVary: true },
        },
      },
      {
        // Character maps, fonts and decoders for unusual PDFs. Their names stay the same when
        // pdf.js is upgraded.
        urlPattern: /\/pdfjs\//,
        handler: 'StaleWhileRevalidate',
        options: { cacheName: 'pdf-resources', expiration: { maxEntries: 200 } },
      },
    ],
  },
};
