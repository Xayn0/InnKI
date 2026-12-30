import { Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, type ReactNode, useCallback, useId, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Input, Spinner } from '@/shared/ui';
import googleLogo from '../assets/google.png';
import { authStore } from '../state/authStore';
import { useGoogleSignInEnabled } from '../state/signInMethodsStore';
import { useAuthAction } from './authHooks';

export function FormMessage({ tone, children }: { tone: 'info' | 'error'; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-md px-3 py-2 text-pretty',
        tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-surface-active',
      )}
    >
      {children}
    </p>
  );
}

interface AuthFieldProps extends ComponentProps<typeof Input> {
  label: string;
  error?: string | null;
  hint?: string;
  children?: ReactNode;
}

export function AuthField({ label, error, hint, children, ...inputProps }: AuthFieldProps) {
  const id = useId();
  const message = error || hint;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          {...inputProps}
        />
        {children}
      </div>
      {message && (
        <p id={`${id}-message`} className={error ? 'text-xs text-danger' : 'text-xs text-fg-muted'}>
          {message}
        </p>
      )}
    </div>
  );
}

interface PasswordFieldProps extends Omit<ComponentProps<typeof AuthField>, 'type' | 'children'> {
  autoComplete: 'current-password' | 'new-password';
}

export function PasswordField(props: PasswordFieldProps) {
  const [isShown, setIsShown] = useState(false);
  return (
    <AuthField
      {...props}
      type={isShown ? 'text' : 'password'}
      autoCapitalize="none"
      spellCheck={false}
      className="pr-9 pointer-coarse:pr-11"
    >
      <IconButton
        label={isShown ? 'Hide password' : 'Show password'}
        size="sm"
        onClick={() => setIsShown(!isShown)}
        className="absolute top-0.5 right-0.5 pointer-coarse:top-0 pointer-coarse:right-0"
      >
        {isShown ? <EyeOff /> : <Eye />}
      </IconButton>
    </AuthField>
  );
}

export function UsernameField({ email }: { email: string }) {
  return (
    <input
      type="text"
      name="email"
      autoComplete="username"
      value={email}
      readOnly
      aria-hidden
      tabIndex={-1}
      className="sr-only"
    />
  );
}

export interface GoogleButtonProps {
  purpose: 'google' | 'again';
  beforeLeaving: () => Promise<unknown>;
  onBeforeSubmit?: () => boolean;
}

export function GoogleButton({ purpose, beforeLeaving, onBeforeSubmit }: GoogleButtonProps) {
  const { isPending, error, run } = useAuthAction();
  const [isLeaving, setIsLeaving] = useState(false);
  const isBusy = isPending || isLeaving;

  const pageShowRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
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
    if (result === 'done') setIsLeaving(true);
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        ref={pageShowRef}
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

export function GoogleSection(props: GoogleButtonProps) {
  const isEnabled = useGoogleSignInEnabled();
  if (isEnabled === false) return null;
  return (
    <div className="mb-4 flex flex-col gap-4">
      {isEnabled ? (
        <GoogleButton {...props} />
      ) : (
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
