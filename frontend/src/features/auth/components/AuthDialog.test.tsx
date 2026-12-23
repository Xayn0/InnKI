import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { AuthFailure } from '../lib/authFailure';
import type { AuthApi } from '../model/types';
import { authStore } from '../state/authStore';
import { useSignInMethodsStore } from '../state/signInMethodsStore';
import { AuthDialog } from './AuthDialog';

const signIn = vi.fn<AuthApi['signIn']>();
const signUp = vi.fn<AuthApi['signUp']>();
const signInWithGoogle = vi.fn<AuthApi['signInWithGoogle']>();
const onOpenChange = vi.fn();
const beforeLeaving = vi.fn(async () => {});

beforeEach(() => {
  vi.resetAllMocks();
  authStore.setState({ status: 'signed-out', user: null, signIn, signUp, signInWithGoogle });
  useSignInMethodsStore.setState({ google: true });
  render(
    <TooltipProvider>
      <AuthDialog open onOpenChange={onOpenChange} beforeLeaving={beforeLeaving} />
    </TooltipProvider>,
  );
});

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
  await userEvent.click(screen.getByRole('checkbox', { name: /I am at least 16/ }));
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long enough{Enter}');

  expect(await screen.findByRole('dialog', { name: 'Confirm your email' })).toBeInTheDocument();
});

it('requires confirming age and terms before creating an account or using Google on sign-up', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Create an account' }));
  const terms = screen.getByRole('checkbox', { name: /I am at least 16/ });
  expect(terms).not.toBeChecked();

  await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  expect(signInWithGoogle).not.toHaveBeenCalled();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Confirm that you are at least 16 and accept the terms.',
  );
  expect(terms).toHaveFocus();

  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long enough{Enter}');
  expect(signUp).not.toHaveBeenCalled();
  expect(terms).toHaveFocus();

  await userEvent.click(terms);
  await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  expect(signInWithGoogle).toHaveBeenCalledWith('google');
});

it('asks to confirm the email when someone signs in too early', async () => {
  signIn.mockRejectedValue(new AuthFailure('Confirm first.', { code: 'email_not_confirmed' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse{Enter}');

  expect(await screen.findByRole('dialog', { name: 'Confirm your email' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled();
});

it('saves the open work before it leaves for Google', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

  expect(signInWithGoogle).toHaveBeenCalledWith('google');
  expect(beforeLeaving.mock.invocationCallOrder[0]).toBeLessThan(
    signInWithGoogle.mock.invocationCallOrder[0] ?? 0,
  );
});

it('says when Google cannot be reached, and lets the user try again', async () => {
  signInWithGoogle.mockRejectedValue(new AuthFailure('You are offline.'));
  await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('You are offline.');
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
});

it('tells password managers what each password is', async () => {
  expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
  await userEvent.click(screen.getByRole('button', { name: 'Create an account' }));
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password');
});
