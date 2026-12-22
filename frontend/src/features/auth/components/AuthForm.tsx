import { Button } from '@/shared/ui';
import { MIN_PASSWORD_LENGTH } from '../lib/authFailure';
import { AuthField } from './AuthField';
import type { AuthFormState } from './useAuthForm';

/** Email and password fields, used for both signing in and creating an account. */
export function AuthForm({ form }: { form: AuthFormState }) {
  const { errors } = form;
  const isSignUp = form.mode === 'sign-up';

  return (
    <>
      <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
        <AuthField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={errors.email}
        />
        <AuthField
          label="Password"
          name="password"
          type="password"
          autoComplete={isSignUp ? 'new-password' : 'current-password'}
          error={errors.password}
          hint={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
        />
        {errors.form && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" variant="primary" loading={form.pending}>
          {isSignUp ? 'Create account' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-4 flex items-center justify-center gap-1 text-fg-muted">
        {isSignUp ? 'Already have an account?' : 'New to InnKI?'}
        <Button variant="ghost" className="px-2 text-accent" onClick={form.switchMode}>
          {isSignUp ? 'Sign in' : 'Create an account'}
        </Button>
      </div>
    </>
  );
}
