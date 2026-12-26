import type { VitePWAOptions } from 'vite-plugin-pwa';

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  injectRegister: false,
  manifest: {
    name: 'InnKI',
    short_name: 'InnKI',
    description: 'An AI scratchpad for thinking on paper.',
    display: 'standalone',
    orientation: 'any',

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

    clientsClaim: true,
    runtimeCaching: [
      {
        urlPattern: /\/assets\/(pdf[-.].*\.m?js|runExport-.*\.js|KaTeX_.*\.woff2)$/,
        handler: 'CacheFirst',
        options: {
          cacheName: 'pdf-engine-and-fonts',
          expiration: { maxEntries: 60 },

          matchOptions: { ignoreVary: true },
        },
      },
      {
        urlPattern: /\/pdfjs\//,
        handler: 'StaleWhileRevalidate',
        options: { cacheName: 'pdf-resources', expiration: { maxEntries: 200 } },
      },
    ],
  },
};
