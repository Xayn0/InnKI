import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { deleteThread, openThread, useThreads, type ThreadSummary } from '../../state/threads';
import { PanelHeader } from './PanelHeader';

vi.mock('../../state/threads');

const SUBSETS: ThreadSummary = {
  id: 'subsets',
  title: 'List all subsets of S',
  updatedAt: new Date().toISOString(),
  isRunning: true,
};
const CHECK: ThreadSummary = { ...SUBSETS, id: 'check', title: 'Check my work', isRunning: false };

function renderHeader(threads: ThreadSummary[], activeId: string | null) {
  vi.mocked(useThreads).mockReturnValue({ threads, activeId });
  render(
    <TooltipProvider>
      <PanelHeader documentId="doc-1" />
    </TooltipProvider>,
  );
}

const openList = () => userEvent.click(screen.getByRole('button', { name: /^Conversations/ }));

beforeEach(() => vi.clearAllMocks());

describe('PanelHeader', () => {
  it('has nothing to choose from before the first question', () => {
    renderHeader([], null);
    expect(screen.getByRole('heading')).toHaveTextContent('New conversation');
    expect(screen.queryByRole('button', { name: /^Conversations/ })).not.toBeInTheDocument();
  });

  it('shows the open conversation, and leads to an earlier one', async () => {
    renderHeader([SUBSETS, CHECK], 'check');
    expect(screen.getByRole('heading')).toHaveTextContent('Check my work');
    await openList();
    expect(screen.getByRole('img', { name: 'Answering' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^List all subsets of S/ }));
    expect(openThread).toHaveBeenCalledWith('doc-1', 'subsets');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('asks before it deletes a conversation', async () => {
    renderHeader([SUBSETS, CHECK], 'check');
    await openList();
    await userEvent.click(screen.getByRole('button', { name: 'Delete “List all subsets of S”' }));
    expect(deleteThread).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(deleteThread).toHaveBeenCalledWith('doc-1', 'subsets');
  });
});
