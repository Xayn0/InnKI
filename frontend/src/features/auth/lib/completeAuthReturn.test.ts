import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthApi } from '../model/types';
import { useAuthReturnStore } from '../state/authReturnStore';
import { authStore } from '../state/authStore';
import { AuthFailure } from './authFailure';
import { completeAuthReturn } from './completeAuthReturn';

const finishSignIn = vi.fn<AuthApi['finishSignIn']>();

const comeBack = (query: string) => {
  window.history.replaceState(null, '', `/${query}`);
  return completeAuthReturn();
};
const followUp = () => useAuthReturnStore.getState().followUp;

beforeEach(() => {
  finishSignIn.mockReset();
  authStore.setState({ status: 'signed-out', user: null, finishSignIn });
  useAuthReturnStore.setState({ followUp: null });
});
afterEach(() => window.history.replaceState(null, '', '/'));

it('cleans the address at once, before anything else can read the code', async () => {
  const done = comeBack('?auth=google&code=abc');
  expect(window.location.search).toBe('');
  await done;
  expect(finishSignIn).toHaveBeenCalledWith('abc');
  expect(followUp()).toBeNull();
});

it('does not use a session in the address, and does not leave it there', async () => {
  await comeBack('#access_token=abc&refresh_token=def&type=magiclink');
  expect(window.location.hash).toBe('');
  expect(finishSignIn).not.toHaveBeenCalled();
  expect(followUp()).toBeNull();
});

it('leaves the code of OpenRouter where it is', async () => {
  await comeBack('?code=abc&state=xyz');
  expect(finishSignIn).not.toHaveBeenCalled();
  expect(window.location.search).toBe('?code=abc&state=xyz');
});

it.each([
  ['reset', { type: 'new-password' }],
  ['again', { type: 'back-to-settings' }],
])('goes on after the return for %s', async (purpose, expected) => {
  await comeBack(`?auth=${purpose}&code=abc`);
  expect(followUp()).toEqual(expected);
});

it.each([
  ['reset', 'forgot-password', /only in the browser/],
  ['google', 'sign-in', /did not work/],
])('helps when the code for %s belongs to another browser', async (purpose, type, notice) => {
  finishSignIn.mockRejectedValue(new AuthFailure('No secret.'));
  await comeBack(`?auth=${purpose}&code=abc`);
  expect(followUp()).toEqual({ type, notice: expect.stringMatching(notice) });
});

it('asks for the password after a confirmation, since a stranger may have chosen it', async () => {
  await comeBack('?auth=confirm&code=abc');
  expect(finishSignIn).not.toHaveBeenCalled();
  expect(followUp()).toEqual({ type: 'sign-in', notice: expect.stringMatching(/is confirmed/) });
});

it('offers a new link when the one to confirm no longer works', async () => {
  await comeBack('?auth=confirm#error=access_denied&error_code=otp_expired');
  expect(followUp()).toEqual({ type: 'sign-in', notice: expect.stringMatching(/has expired/) });
});

it('does not ask someone to sign in who still is', async () => {
  authStore.setState({ status: 'signed-in' });
  await comeBack('?auth=google&error=access_denied');
  expect(followUp()).toBeNull();
});
