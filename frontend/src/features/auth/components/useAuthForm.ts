/** State and submission of the sign-in / sign-up form. */
import { useState, type SubmitEvent } from 'react';
import { AuthFailure } from '../lib/authFailure';
import {
  validateCredentials,
  type AuthMode,
  type CredentialErrors,
} from '../lib/validateCredentials';
import { authStore } from '../state/authStore';

interface FormErrors extends CredentialErrors {
  /** A problem that belongs to no single field, such as wrong credentials. */
  form?: string;
}

export type AuthFormState = ReturnType<typeof useAuthForm>;

export function useAuthForm(onSignedIn: () => void) {
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  /** Set when an account was created but its email address has to be confirmed first. */
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);

  const switchMode = () => {
    setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in');
    setErrors({});
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email')).trim();
    const password = String(values.get('password'));

    const invalid = validateCredentials(mode, email, password);
    setErrors(invalid);
    const firstInvalidField = invalid.email ? 'email' : invalid.password ? 'password' : null;
    if (firstInvalidField) {
      form.querySelector<HTMLInputElement>(`[name=${firstInvalidField}]`)?.focus();
      return;
    }

    setPending(true);
    try {
      const { signIn, signUp } = authStore.getState();
      await (mode === 'sign-in' ? signIn(email, password) : signUp(email, password));
      if (authStore.getState().status === 'signed-in') onSignedIn();
      else setUnconfirmedEmail(email);
    } catch (error) {
      const message = error instanceof AuthFailure ? error.message : 'Something went wrong.';
      setErrors({ form: message });
    } finally {
      setPending(false);
    }
  };

  return { mode, errors, pending, unconfirmedEmail, switchMode, submit };
}
