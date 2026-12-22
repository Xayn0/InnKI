/**
 * "Connect OpenRouter": OAuth with PKCE, entirely in the browser. OpenRouter creates a key that
 * belongs to the user and is billed to them.
 *
 * Only the one-time verifier and state touch sessionStorage, because the page is left in between.
 * The key itself is handed straight to the connection store, never to browser storage.
 */
import { toast } from '@/shared/ui';
import { toFailure } from '../api/AssistantError';
import { connectKey } from '../state/connectionStore';
import { codeChallenge, randomToken } from './pkce';

const AUTHORIZE_URL = 'https://openrouter.ai/auth';
const EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
const PENDING_KEY = 'innki.openrouter.pending';
/** Authorization codes expire after ten minutes, so an older attempt was abandoned. */
const MAX_AGE_MS = 10 * 60 * 1000;
/** Spending limit in USD that OpenRouter suggests. The user can change it there. */
const SUGGESTED_LIMIT = '10';
const TOAST_ID = 'openrouter-connection';

interface PendingConnection {
  verifier: string;
  state: string;
  startedAt: number;
}

/** Leaves the page for OpenRouter, which sends the user back to where the app starts. */
export async function startOpenRouterConnection(): Promise<void> {
  const pending: PendingConnection = {
    verifier: randomToken(),
    state: randomToken(),
    startedAt: Date.now(),
  };
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    callback_url: window.location.origin + import.meta.env.BASE_URL,
    code_challenge: await codeChallenge(pending.verifier),
    code_challenge_method: 'S256',
    state: pending.state,
    key_label: 'InnKI',
    limit: SUGGESTED_LIMIT,
  }).toString();
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  window.location.assign(url);
}

/**
 * Call once on app boot. If the user is returning from OpenRouter, exchanges the code in the URL
 * for their key, stores it safely and cleans the URL. Does nothing otherwise: Supabase also uses
 * `?code=` for its own links, so a code only counts together with the state from this browser.
 */
export async function completeOpenRouterConnection(): Promise<void> {
  const pending = takePending();
  if (!pending) return;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (!code) {
    if (params.has('error')) {
      removeFromUrl('error', 'error_description');
      toast.info('OpenRouter was not connected', { id: TOAST_ID });
    }
    return;
  }
  if (params.get('state') !== pending.state) return;

  removeFromUrl('code', 'state');
  try {
    const apiKey = await exchangeCode(code, pending.verifier);
    const location = await connectKey({ provider: 'openrouter', apiKey });
    toast.success('OpenRouter is connected', {
      id: TOAST_ID,
      description:
        location === 'account'
          ? 'Your runs now use your OpenRouter credit.'
          : 'Your runs use your OpenRouter credit until you close or reload this tab.',
    });
  } catch (error) {
    toast.error('Could not connect OpenRouter', {
      id: TOAST_ID,
      description: toFailure(error).message,
      action: { label: 'Try again', onClick: () => void startOpenRouterConnection() },
    });
  }
}

async function exchangeCode(code: string, verifier: string): Promise<string> {
  const response = await fetch(EXCHANGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  });
  const body = (await response.json()) as { key?: string };
  if (!response.ok || !body.key) throw new Error(`OpenRouter answered ${response.status}`);
  return body.key;
}

/** Reads and removes the started attempt: its verifier must not be used twice. */
function takePending(): PendingConnection | null {
  try {
    const saved = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    const pending = saved && (JSON.parse(saved) as PendingConnection);
    return pending && Date.now() - pending.startedAt < MAX_AGE_MS ? pending : null;
  } catch {
    // Storage is blocked or its content is broken. Either way there is nothing to complete.
    return null;
  }
}

function removeFromUrl(...names: string[]): void {
  const url = new URL(window.location.href);
  for (const name of names) url.searchParams.delete(name);
  window.history.replaceState(window.history.state, '', url);
}
