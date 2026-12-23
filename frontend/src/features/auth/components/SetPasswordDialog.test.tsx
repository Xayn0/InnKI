import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { AuthFailure } from '../lib/authFailure';
import type { AuthApi, AuthUser } from '../model/types';
import { authStore } from '../state/authStore';
import { useSignInMethodsStore } from '../state/signInMethodsStore';
import { SetPasswordDialog } from './SetPasswordDialog';

// Otherwise the result would depend on whether Supabase is configured where the tests run.
vi.mock('../state/signInMethodsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../state/signInMethodsStore')>()),
  loadSignInMethods: async () => {},
}));

const USER: AuthUser = { id: 'u', email: 'ada@example.com', hasPassword: true, hasGoogle: false };

const confirmPassword = vi.fn<AuthApi['confirmPassword']>();
const setPassword = vi.fn<AuthApi['setPassword']>();
const onClose = vi.fn();

function show(user: AuthUser) {
  render(
    <TooltipProvider>
      <SetPasswordDialog
        user={user}
        asksForCurrent={user.hasPassword}
        beforeLeaving={async () => {}}
        onClose={onClose}
      />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  authStore.setState({ status: 'signed-in', user: USER, confirmPassword, setPassword });
  useSignInMethodsStore.setState({ google: true });
});

it('changes the password only after the current one was right', async () => {
  confirmPassword.mockRejectedValueOnce(new AuthFailure('This password is not correct.'));
  show(USER);
  await userEvent.type(screen.getByLabelText('Current password'), 'wrong');
  await userEvent.type(screen.getByLabelText('New password'), 'correct horse{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('This password is not correct.');
  expect(setPassword).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(setPassword).toHaveBeenCalledWith('correct horse');
  expect(onClose).toHaveBeenCalled();
});

it('sends the user of a Google account back to Google when the sign-in is too old', async () => {
  setPassword.mockRejectedValue(new AuthFailure('Too old.', { code: 'sign_in_again' }));
  show({ ...USER, hasPassword: false, hasGoogle: true });
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('New password'), 'correct horse{Enter}');

  expect(await screen.findByRole('dialog', { name: 'Sign in again' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
});
