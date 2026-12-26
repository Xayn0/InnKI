import type { Plugin } from 'vite';

const RENDERERS = 'src/features/blocks/richText/renderers.ts';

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

        return html.replace(APP_SCRIPT, `<script>${script}</script>\n    ${APP_SCRIPT}`);
      },
    },
  };
}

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
