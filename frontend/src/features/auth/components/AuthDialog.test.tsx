import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { AuthFailure } from '../lib/authFailure';
import type { AuthApi } from '../model/types';
import { authStore } from '../state/authStore';
import { AuthDialog } from './AuthDialog';

const signIn = vi.fn<AuthApi['signIn']>();
const signUp = vi.fn<AuthApi['signUp']>();
const onOpenChange = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  authStore.setState({ status: 'signed-out', user: null, signIn, signUp });
  render(
    <TooltipProvider>
      <AuthDialog open onOpenChange={onOpenChange} />
    </TooltipProvider>,
  );
});

afterEach(cleanup);

it('signs in and closes', async () => {
  signIn.mockImplementation(async () => authStore.setState({ status: 'signed-in' }));

  await userEvent.type(screen.getByLabelText('Email'), ' ada@example.com ');
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse{Enter}');

  expect(signIn).toHaveBeenCalledWith('ada@example.com', 'correct horse');
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('points out invalid fields without sending anything', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Create an account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'short');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect(screen.getByLabelText('Password')).toHaveFocus();
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
    'Use at least 8 characters.',
  );
  expect(signUp).not.toHaveBeenCalled();
});

it('shows why signing in failed and stays open', async () => {
  signIn.mockRejectedValue(new AuthFailure('Email or password is incorrect.'));

  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'wrong{Enter}');

  expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');
  expect(onOpenChange).not.toHaveBeenCalled();
});

it('asks to confirm the email when the project requires it', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Create an account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long enough{Enter}');

  expect(await screen.findByRole('dialog', { name: 'Confirm your email' })).toBeInTheDocument();
});
