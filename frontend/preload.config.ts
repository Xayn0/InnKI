/**
 * Lets the very first visit load everything it needs at once. It opens the example, which cannot be
 * shown before the math renderers and their fonts are there. By itself, the browser finds out about
 * the renderers only when the app runs, and about the fonts only when a formula is shown. On a phone,
 * each of them then costs another round trip, and the toolbar waits for all of them.
 *
 * The low priority keeps them out of the way of the app itself, so the window does not show up later.
 * Later visits have the files from the service worker, if they need them at all.
 */
import type { Plugin } from 'vite';

/** The entry of the chunk that `loadRichText` loads. */
const RENDERERS = 'src/features/blocks/richText/renderers.ts';
/** The fonts of the formulas in the example. Without one of them here, it only loads later. */
const EXAMPLE_FONTS = /KaTeX_(AMS-Regular|Main-Regular|Math-Italic)-[^/]*\.woff2$/;
const APP_SCRIPT = '<script type="module"';

type Preload = { rel: 'modulepreload' | 'preload'; href: string; as?: string; type?: string };

export function preloadFirstVisit(): Plugin {
  let base = '/';
  return {
    name: 'innki-preload-first-visit',
    apply: 'build',
    configResolved: (config) => {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html, { bundle = {}, path }) => {
        if (path !== '/index.html') return;
        const renderers = Object.values(bundle)
          .filter((file) => file.type === 'chunk')
          .find(({ facadeModuleId }) => facadeModuleId?.endsWith(RENDERERS));
        const styles = [...(renderers?.viteMetadata?.importedCss ?? [])];
        const fonts = Object.keys(bundle).filter((name) => EXAMPLE_FONTS.test(name));
        if (!renderers || !html.includes(APP_SCRIPT)) {
          throw new Error('Cannot find what the first visit needs');
        }
        const script = preloadScript([
          { rel: 'modulepreload', href: base + renderers.fileName },
          ...styles.map((name): Preload => ({ rel: 'preload', as: 'style', href: base + name })),
          ...fonts.map((name): Preload => ({
            rel: 'preload',
            as: 'font',
            type: 'font/woff2',
            href: base + name,
          })),
        ]);
        // In front of the stylesheet, which would hold the script back.
        return html.replace(APP_SCRIPT, `<script>${script}</script>\n    ${APP_SCRIPT}`);
      },
    },
  };
}

/** The key is the one that src/features/workspace/lifecycle/connectWorkspace.ts sets. */
function preloadScript(links: Preload[]): string {
  return `
      // On the first visit only, see preload.config.ts.
      (function () {
        try {
          if (localStorage.getItem('innki.welcomed')) return;
        } catch (error) {
          // Storage can be blocked. Every visit is then like the first one.
        }
        ${JSON.stringify(links)}.forEach(function (link) {
          document.head.append(
            Object.assign(document.createElement('link'), link, {
              crossOrigin: '',
              fetchPriority: 'low',
            }),
          );
        });
      })();
    `;
}
