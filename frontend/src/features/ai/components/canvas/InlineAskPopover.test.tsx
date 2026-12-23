import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { InlineAskPopover } from './InlineAskPopover';

function openPopover(pointer: 'fine' | 'coarse') {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === `(pointer: ${pointer})` }));
  render(
    <TooltipProvider>
      <InlineAskPopover documentId="doc-1" anchor={new DOMRect()} onClose={() => {}} />
    </TooltipProvider>,
  );
  return screen.getByRole('textbox', { name: 'Ask the assistant' });
}

afterEach(() => vi.unstubAllGlobals());

describe('InlineAskPopover', () => {
  it('is ready for typing with a mouse', () => {
    expect(openPopover('fine')).toHaveFocus();
  });

  it('does not open the on-screen keyboard of a tablet, but takes what a real one types', async () => {
    const field = openPopover('coarse');
    expect(field).not.toHaveFocus();
    await userEvent.keyboard('Plot it');
    expect(field).toHaveValue('Plot it');
  });
});
