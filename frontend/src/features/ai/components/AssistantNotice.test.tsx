import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { afterNotice, useNoticeStore } from '../state/noticeStore';
import { AUTO_MODEL, useSettingsStore } from '../state/settingsStore';
import { AssistantNotice } from './AssistantNotice';

const ask = vi.fn();
const notice = () => screen.queryByRole('dialog', { name: 'Before your first question' });

function askWith(model: string): void {
  useSettingsStore.setState({ model });
  afterNotice(ask);
  render(
    <TooltipProvider>
      <AssistantNotice />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  ask.mockReset();
  useNoticeStore.setState({ isRead: false, waiting: null });
});

it('holds the first question back until the notice is read, and no later one', async () => {
  askWith(AUTO_MODEL);
  expect(notice()).toBeInTheDocument();
  expect(ask).not.toHaveBeenCalled();
  const continueButton = screen.getByRole('button', { name: 'Continue' });
  expect(continueButton).toBeDisabled();

  await userEvent.click(screen.getByRole('checkbox', { name: /I understand my canvas/ }));
  expect(continueButton).toBeEnabled();
  await userEvent.click(continueButton);
  expect(ask).toHaveBeenCalledTimes(1);
  afterNotice(ask);
  expect(ask).toHaveBeenCalledTimes(2);

  // As after a reload.
  vi.resetModules();
  const reloaded = await import('../state/noticeStore');
  expect(reloaded.useNoticeStore.getState().isRead).toBe(true);
});

it('drops the question on Cancel, and explains again the next time', async () => {
  askWith(AUTO_MODEL);
  await userEvent.click(screen.getByRole('checkbox', { name: /I understand my canvas/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(ask).not.toHaveBeenCalled();
  expect(useNoticeStore.getState()).toEqual({ isRead: false, waiting: null });
});

it.each(['own:mistral:large', 'claude-opus-5-6'])(
  'stays quiet for %s, which only an account of the user can answer',
  (model) => {
    askWith(model);
    expect(notice()).not.toBeInTheDocument();
    expect(ask).toHaveBeenCalledTimes(1);
  },
);

it('is shown for the free model', () => {
  askWith('free');
  expect(notice()).toBeInTheDocument();
});
