import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Toaster } from './Toaster';
import { toast, useToastStore } from './toastStore';
import { TooltipProvider } from './TooltipProvider';

it('keeps a toast that its own action has shown under the same id', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  render(
    <TooltipProvider>
      <Toaster />
    </TooltipProvider>,
  );
  const retry = () => toast.info('Importing documents…', { id: 'import' });
  toast.error('Could not import', { id: 'import', action: { label: 'Try again', onClick: retry } });

  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(useToastStore.getState().toasts).toMatchObject([
    { message: 'Importing documents…', closing: false },
  ]);
  vi.unstubAllGlobals();
});
