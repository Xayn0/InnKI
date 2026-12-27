import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { startTimer } from '../../model/timer';
import { useNotebookStore } from '../../state/notebookStore';
import { startSession } from '../../state/startTimers';
import { setTimer, useTimerStore } from '../../state/timerStore';
import { booked, NOON } from '../../testing/fixtures';
import { SessionDialog } from './SessionDialog';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
  useNotebookStore.setState({ notebooks: [{ id: 'math', name: 'Maths' }], open: vi.fn() });
  setTimer(null);
});

afterEach(() => {
  setTimer(null);
  vi.useRealTimers();
});

describe('SessionDialog and startSession active timer guard', () => {
  it('hides Start now and does not mark the session over while its timer is active', () => {
    const session = booked(new Date(NOON.getTime() - 10 * 60_000), 5, {
      id: 'active-1',
      plannedMinutes: 60,
    });
    setTimer(startTimer(session.id, session.plan, NOON.getTime() - 5 * 60_000));

    render(
      <TooltipProvider>
        <SessionDialog session={session} onClose={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Start now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Book it again' })).toBeNull();
  });

  it('keeps existing timer elapsed time when startSession is called for the active session', () => {
    const session = booked(new Date(NOON.getTime() - 10 * 60_000), 5, {
      id: 'active-2',
      plannedMinutes: 60,
    });
    const startedAt = NOON.getTime() - 7 * 60_000;
    setTimer(startTimer(session.id, session.plan, startedAt));

    vi.setSystemTime(new Date(NOON.getTime() + 60_000));
    startSession(session);

    expect(useTimerStore.getState().timer?.countedUntil).toBe(startedAt);
  });
});
