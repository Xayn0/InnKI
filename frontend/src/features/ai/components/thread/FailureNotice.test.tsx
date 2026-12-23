import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { useSettingsDialogStore } from '../../state/settingsDialogStore';
import { FailureNotice } from './FailureNotice';

it('offers an own AI account instead of another try when the plan is used up', async () => {
  const message = 'You get new questions on 1 January.';
  render(<FailureNotice failure={{ code: 'plan_limit', message }} onRetry={vi.fn()} />);

  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Use your own account' }));
  expect(useSettingsDialogStore.getState().isOpen).toBe(true);
});
