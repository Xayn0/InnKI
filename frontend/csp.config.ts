/**
 * The Content-Security-Policy of the production build. GitHub Pages cannot send headers, so it is a
 * meta tag. If a hole ever lets foreign markup into the page, the policy keeps it from running
 * scripts and from sending the user's session to another server.
 *
 * The dev server has no policy, because hot reloading needs inline scripts and a socket.
 */
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/** The browser reads the encoding from the first kilobyte of the file, so it stays in front. */
const CHARSET_TAG = '<meta charset="UTF-8" />';
const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g;

export function contentSecurityPolicy(): Plugin {
  let env: Record<string, string | undefined> = {};
  return {
    name: 'innki-content-security-policy',
    apply: 'build',
    configResolved: (config) => {
      env = config.env;
    },
    transformIndexHtml: {
      // After all other plugins, so that the hashes match the scripts as they are published.
      order: 'post',
      handler: (html) => {
        if (!html.includes(CHARSET_TAG)) throw new Error('A page has no place for the policy');
        const tag = `<meta http-equiv="Content-Security-Policy" content="${policy(html, env)}" />`;
        return html.replace(CHARSET_TAG, `${CHARSET_TAG}\n    ${tag}`);
      },
    },
  };
}

function policy(html: string, env: Record<string, string | undefined>): string {
  const inlineScripts = [...html.matchAll(INLINE_SCRIPT)].map(([, code = '']) => hash(code));
  // Both are optional, see src/config/env.ts.
  const ownServers = [env.VITE_API_BASE_URL, env.VITE_SUPABASE_URL].flatMap((url) =>
    url?.trim() ? [new URL(url).origin] : [],
  );
  const directives = {
    'default-src': ["'self'"],
    // pdf.js and the lazy OneNote importer decode files with WebAssembly.
    'script-src': ["'self'", ...inlineScripts, "'wasm-unsafe-eval'"],
    // KaTeX positions the parts of a formula with style attributes.
    'style-src': ["'self'", "'unsafe-inline'"],
    // Vite puts small files into the stylesheet, among them one of the math fonts.
    'font-src': ["'self'", 'data:'],
    // The profile picture of users who sign in with Google.
    'img-src': ["'self'", 'data:', 'blob:', 'https://lh3.googleusercontent.com'],
    // OpenRouter hands out the key when the user connects their account.
    'connect-src': ["'self'", ...ownServers, 'https://openrouter.ai'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

function hash(code: string): string {
  // Browsers hash the script with the line endings that HTML prescribes.
  const normalized = code.replaceAll('\r\n', '\n');
  return `'sha256-${createHash('sha256').update(normalized).digest('base64')}'`;
}
