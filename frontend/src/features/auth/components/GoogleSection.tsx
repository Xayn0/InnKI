import { useEffect } from 'react';
import { loadSignInMethods, useSignInMethodsStore } from '../state/signInMethodsStore';
import { GoogleButton, type GoogleButtonProps } from './GoogleButton';

/** Google above a form with email and password, or nothing when it is not switched on. */
export function GoogleSection(props: GoogleButtonProps) {
  const isEnabled = useSignInMethodsStore((s) => s.google);
  useEffect(() => void loadSignInMethods(), []);

  if (isEnabled === false) return null;
  return (
    <div className="mb-4 flex flex-col gap-4">
      {isEnabled ? (
        <GoogleButton {...props} />
      ) : (
        // Keeps the place, so that the fields do not jump away from the finger.
        <div aria-hidden className="h-10 rounded-md bg-surface-active" />
      )}
      <div className="flex items-center gap-3 text-xs text-fg-muted">
        <span aria-hidden className="h-px flex-1 bg-border-strong" />
        or
        <span aria-hidden className="h-px flex-1 bg-border-strong" />
      </div>
    </div>
  );
}
