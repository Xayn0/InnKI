import { useEffect, useState } from 'react';
import { Spinner } from '@/shared/ui';
import googleLogo from '../assets/google.png';
import { authStore } from '../state/authStore';
import { FormMessage } from './FormMessage';
import { useAuthAction } from './useAuthAction';

export interface GoogleButtonProps {
  /** Whether this is the way in, or the proof that it is still the same person. */
  purpose: 'google' | 'again';
  /** Saves the open work, because the page is left for Google. */
  beforeLeaving: () => Promise<unknown>;
  /** Optional gate checked before leaving for Google (e.g. sign-up terms checkbox). */
  onBeforeSubmit?: () => boolean;
}

/**
 * "Continue with Google". Its logo, colors and wording follow Google's branding rules, see
 * https://developers.google.com/identity/branding-guidelines.
 */
export function GoogleButton({ purpose, beforeLeaving, onBeforeSubmit }: GoogleButtonProps) {
  const { isPending, error, run } = useAuthAction();
  const [isLeaving, setIsLeaving] = useState(false);
  const isBusy = isPending || isLeaving;

  // Going back from Google can bring this very page back, as it was left.
  useEffect(() => {
    const stay = () => setIsLeaving(false);
    window.addEventListener('pageshow', stay);
    return () => window.removeEventListener('pageshow', stay);
  }, []);

  const leave = async () => {
    if (onBeforeSubmit && !onBeforeSubmit()) return;
    const result = await run(async () => {
      await beforeLeaving();
      await authStore.getState().signInWithGoogle(purpose);
    });
    // The page stays for another moment, until Google answers.
    if (result === 'done') setIsLeaving(true);
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        disabled={isBusy}
        aria-busy={isBusy || undefined}
        onClick={() => void leave()}
        className="pressable flex h-10 w-full items-center justify-center gap-2.5 rounded-md border border-google-border bg-google px-3 font-medium text-google-fg hover:bg-google-hover disabled:pointer-events-none"
      >
        <span className="flex size-5 items-center justify-center">
          {isBusy ? <Spinner /> : <img src={googleLogo} alt="" width={20} height={20} />}
        </span>
        Continue with Google
      </button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
