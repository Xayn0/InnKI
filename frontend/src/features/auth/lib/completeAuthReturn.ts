/**
 * Finishes what the user left the page for: signing in with Google, or a link from an email.
 *
 * Both bring back a one-time code. It becomes a session only together with the secret that stayed in the
 * browser that asked for it (PKCE), so a link from someone else cannot sign anybody in. It also means
 * that a link which is opened in another browser or app cannot sign in there.
 *
 * After an address was confirmed, the user signs in with their password instead. Supabase keeps the first
 * password that anyone chose for an address, and that may have been a stranger. A user whose password is
 * not accepted resets it, which locks the stranger out. Signed in right away, they would never notice.
 */
import { assertNever } from '@/shared/lib/assert';
import { toast } from '@/shared/ui';
import type { AuthPurpose } from '../model/types';
import { useAuthReturnStore, type AuthFollowUp } from '../state/authReturnStore';
import { authStore } from '../state/authStore';
import { explainErrorCode } from './authFailure';
import { bringsSession, readAuthReturn, withoutAuthReturn } from './authReturn';

/**
 * Call once when the app starts, before anything else looks for a `code` in the address. Does nothing
 * unless the user is just coming back.
 */
export async function completeAuthReturn(): Promise<void> {
  const address = window.location.href;
  const result = readAuthReturn(address);
  if (!result && !bringsSession(address)) return;
  window.history.replaceState(window.history.state, '', withoutAuthReturn(address));
  if (!result) return;

  const { purpose, code, errorCode } = result;
  if (purpose === 'confirm') {
    await followUp(errorCode === null ? CONFIRMED : NOT_CONFIRMED);
    return;
  }
  if (code === null) {
    await followUp(afterError(purpose, errorCode));
    return;
  }
  try {
    await authStore.getState().finishSignIn(code);
  } catch {
    await followUp(afterUnusableCode(purpose));
    return;
  }
  if (purpose === 'reset') await followUp({ type: 'new-password' });
  if (purpose === 'again') await followUp({ type: 'back-to-settings' });
}

const CONFIRMED: AuthFollowUp = {
  type: 'sign-in',
  notice: 'Your email is confirmed. Sign in with your password to continue.',
};
const NOT_CONFIRMED: AuthFollowUp = {
  type: 'sign-in',
  notice:
    'This link has expired or was already used. Sign in. If your email is not confirmed yet, you can send yourself a new link.',
};

type SignInPurpose = Exclude<AuthPurpose, 'confirm'>;

/** Supabase or Google reported a problem. */
function afterError(purpose: SignInPurpose, errorCode: string | null): AuthFollowUp {
  switch (purpose) {
    case 'google':
    case 'again':
      return { type: 'sign-in', notice: explainGoogleError(errorCode) };
    case 'reset':
      return {
        type: 'forgot-password',
        notice: 'This link has expired or was already used. Get a new one here.',
      };
    default:
      return assertNever(purpose);
  }
}

function explainGoogleError(errorCode: string | null): string {
  if (errorCode === 'access_denied') return 'Signing in with Google was cancelled.';
  return (
    explainErrorCode(errorCode ?? '') ??
    'Signing in with Google did not work. Try again, or use your email.'
  );
}

/** The code is not from this browser, is too old, or the connection broke. */
function afterUnusableCode(purpose: SignInPurpose): AuthFollowUp {
  switch (purpose) {
    case 'google':
    case 'again':
      return { type: 'sign-in', notice: explainGoogleError(null) };
    case 'reset':
      return {
        type: 'forgot-password',
        notice:
          'A link works only in the browser in which you asked for it. Get a new one for this browser here.',
      };
    default:
      return assertNever(purpose);
  }
}

async function followUp(next: AuthFollowUp): Promise<void> {
  await untilAuthIsKnown();
  const isSignedIn = authStore.getState().status === 'signed-in';
  // Someone who is signed in all the same needs no form to sign in.
  if (isSignedIn && 'notice' in next) toast.info(next.notice);
  else useAuthReturnStore.setState({ followUp: next });
}

/** A saved session may still be on its way. */
function untilAuthIsKnown(): Promise<void> {
  return new Promise((resolve) => {
    if (authStore.getState().status !== 'loading') return resolve();
    const stop = authStore.subscribe(({ status }) => {
      if (status === 'loading') return;
      stop();
      resolve();
    });
  });
}
