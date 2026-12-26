import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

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

  const ownServers = [env.VITE_API_BASE_URL, env.VITE_SUPABASE_URL].flatMap((url) =>
    url?.trim() ? [new URL(url).origin] : [],
  );
  const directives = {
    'default-src': ["'self'"],

    'script-src': ["'self'", ...inlineScripts, "'wasm-unsafe-eval'"],

    'style-src': ["'self'", "'unsafe-inline'"],

    'font-src': ["'self'", 'data:'],

    'img-src': ["'self'", 'data:', 'blob:', 'https://lh3.googleusercontent.com'],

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
  const normalized = code.replaceAll('\r\n', '\n');
  return `'sha256-${createHash('sha256').update(normalized).digest('base64')}'`;
}
