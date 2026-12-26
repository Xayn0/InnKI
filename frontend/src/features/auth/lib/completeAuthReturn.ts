import { assertNever } from '@/shared/lib/assert';
import { toast } from '@/shared/ui';
import type { AuthPurpose } from '../model/types';
import { useAuthReturnStore, type AuthFollowUp } from '../state/authReturnStore';
import { authStore } from '../state/authStore';
import { explainErrorCode } from './authFailure';
import { bringsSession, readAuthReturn, withoutAuthReturn } from './authReturn';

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

  if (isSignedIn && 'notice' in next) toast.info(next.notice);
  else useAuthReturnStore.setState({ followUp: next });
}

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
