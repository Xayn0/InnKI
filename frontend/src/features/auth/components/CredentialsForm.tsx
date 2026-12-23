import { useState, type SubmitEvent } from 'react';
import { LEGAL_PAGES } from '@/shared/lib/legalPages';
import { Button } from '@/shared/ui';
import { MIN_PASSWORD_LENGTH } from '../lib/authFailure';
import { emailProblem, newPasswordProblem, passwordProblem } from '../lib/validateFields';
import { authStore } from '../state/authStore';
import { AuthField } from './AuthField';
import type { AuthViewProps } from './AuthDialog';
import { FormMessage } from './FormMessage';
import { PasswordField } from './PasswordField';
import { useAuthAction } from './useAuthAction';

interface CredentialsFormProps extends AuthViewProps {
  mode: 'sign-in' | 'sign-up';
  onSignedIn: () => void;
  /** Optional gate checked before creating an account (e.g. sign-up terms checkbox). */
  onBeforeSubmit?: () => boolean;
}

/** Email and password, for both signing in and creating an account. */
export function CredentialsForm(props: CredentialsFormProps) {
  const { mode, email, onEmailChange, onViewChange, onSignedIn, onBeforeSubmit } = props;
  const isSignUp = mode === 'sign-up';
  const [problems, setProblems] = useState<{ email?: string | null; password?: string | null }>({});
  const { isPending, error, run } = useAuthAction();

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password'));
    const found = {
      email: emailProblem(email.trim()),
      password: isSignUp ? newPasswordProblem(password) : passwordProblem(password),
    };
    setProblems(found);
    const invalidField = found.email ? 'email' : found.password ? 'password' : null;
    if (invalidField) {
      form.querySelector<HTMLInputElement>(`[name=${invalidField}]`)?.focus();
      return;
    }
    if (onBeforeSubmit && !onBeforeSubmit()) return;

    const { signIn, signUp } = authStore.getState();
    const result = await run(() => (isSignUp ? signUp : signIn)(email.trim(), password));
    // Signing in reloads the workspace, which closes its dialogs. Another one may be open by now.
    if (!form.isConnected) return;
    if (authStore.getState().status === 'signed-in') onSignedIn();
    else if (result === 'done') {
      onViewChange({ type: 'inbox', purpose: 'confirm', email: email.trim(), isJustSent: true });
    } else if (result === 'email_not_confirmed') {
      onViewChange({ type: 'inbox', purpose: 'confirm', email: email.trim(), isJustSent: false });
    }
  };

  return (
    <>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <AuthField
          label="Email"
          name="email"
          type="email"
          // Password managers save the password under this name.
          autoComplete="username"
          spellCheck={false}
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          error={problems.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete={isSignUp ? 'new-password' : 'current-password'}
          error={problems.password}
          hint={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
        />
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <Button type="submit" variant="primary" loading={isPending}>
          {isSignUp ? 'Create account' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-1 text-fg-muted">
        {isSignUp ? 'Already have an account?' : 'New to InnKI?'}
        <Button
          variant="ghost"
          className="px-2 text-accent"
          onClick={() => onViewChange({ type: isSignUp ? 'sign-in' : 'sign-up' })}
        >
          {isSignUp ? 'Sign in' : 'Create an account'}
        </Button>
        {!isSignUp && (
          <Button
            variant="ghost"
            className="px-2 text-accent"
            onClick={() => onViewChange({ type: 'forgot-password' })}
          >
            Forgot password?
          </Button>
        )}
      </div>
      {!isSignUp && (
        <p className="mt-3 text-center text-xs text-pretty text-fg-muted">
          By continuing, you confirm that you are at least 16 and accept the{' '}
          <a href={LEGAL_PAGES.terms} target="_blank" rel="noreferrer" className="underline">
            terms
          </a>
          . What is stored is on the{' '}
          <a href={LEGAL_PAGES.privacy} target="_blank" rel="noreferrer" className="underline">
            privacy page
          </a>
          .
        </p>
      )}
    </>
  );
}
