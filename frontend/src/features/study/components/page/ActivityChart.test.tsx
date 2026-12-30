import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { StudyBreak } from '@/services/persistence';
import { booked, timed } from '../../testing/fixtures';
import { ActivityChart } from './ActivityChart';

const DEC_27 = new Date(2026, 11, 27, 16, 0);

function makeBreak(id: string, startsAt: Date, durationSeconds: number): StudyBreak {
  return {
    id,
    sessionId: null,
    notebookId: 'math',
    kind: 'standalone',
    startsAt: startsAt.toISOString(),
    targetSeconds: 300,
    durationSeconds,
  };
}

describe('ActivityChart', () => {
  it('renders 7d bars, summary subtitle, avg tag, and floating hover popover with full details', async () => {
    const user = userEvent.setup();
    const sessions = [
      booked(new Date(2026, 11, 21, 9, 0), 60),
      booked(new Date(2026, 11, 21, 11, 0), 45),
      booked(new Date(2026, 11, 21, 14, 0), 0),
      timed(new Date(2026, 11, 21, 16, 0), 30),
      timed(new Date(2026, 11, 27, 10, 0), 60),
    ];
    const breaks = [
      makeBreak('b1', new Date(2026, 11, 21, 10, 15), 10 * 60),
      makeBreak('b2', new Date(2026, 11, 21, 12, 0), 15 * 60),
    ];

    render(<ActivityChart sessions={sessions} breaks={breaks} range="7d" now={DEC_27} />);

    expect(screen.getByRole('heading', { name: 'Daily focus & breaks' })).toBeInTheDocument();
    expect(screen.getByText('Total 3 h 15 min · Avg 28 min/day')).toBeInTheDocument();
    expect(screen.getByText('Avg')).toBeInTheDocument();

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(7);

    const mondayButton = buttons[0];
    expect(mondayButton).toBeDefined();
    await user.hover(mondayButton!);

    const popover = screen.getByRole('tooltip');
    expect(popover).toHaveAttribute('data-align', 'left');
    expect(within(popover).getByText('Monday, Dec 21st')).toBeInTheDocument();
    expect(within(popover).getByText('2 h 15 min')).toBeInTheDocument();
    expect(within(popover).getByText('3 sessions')).toBeInTheDocument();
    expect(within(popover).getByText('2/3 booked kept')).toBeInTheDocument();
    expect(within(popover).getByText('25 min · 2 breaks')).toBeInTheDocument();

    const todayButton = buttons[6];
    expect(todayButton).toBeDefined();
    await user.hover(todayButton!);

    const todayPopover = screen.getByRole('tooltip');
    expect(todayPopover).toHaveAttribute('data-align', 'right');
    expect(within(todayPopover).getByText('Today, Dec 27th')).toBeInTheDocument();
    expect(within(todayPopover).getByText('1 h')).toBeInTheDocument();
    expect(within(todayPopover).getByText('1 session')).toBeInTheDocument();
    expect(within(todayPopover).getByText('No breaks')).toBeInTheDocument();

    await user.unhover(todayButton!);
    expect(screen.queryByRole('tooltip')).toBeNull();

    const midButton = buttons[3];
    expect(midButton).toBeDefined();
    fireEvent.focus(midButton!);
    const midPopover = screen.getByRole('tooltip');
    expect(midPopover).toHaveAttribute('data-align', 'center');
    expect(within(midPopover).getByText('Thursday, Dec 24th')).toBeInTheDocument();
    expect(within(midPopover).getByText('No focus')).toBeInTheDocument();

    fireEvent.blur(midButton!);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.pointerDown(mondayButton!);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('renders 30d bars with readable non-repeating date ticks and zero bare month labels', () => {
    render(<ActivityChart sessions={[]} breaks={[]} range="30d" now={DEC_27} />);

    expect(screen.getByText('Last 30 days')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(30);

    for (const tick of ['Nov 28', 'Dec 3', 'Dec 8', 'Dec 13', 'Dec 18', 'Dec 23', 'Dec 27']) {
      expect(screen.getByText(tick)).toBeInTheDocument();
    }
    expect(screen.queryByText('Dec')).toBeNull();
    expect(screen.queryByText('Nov')).toBeNull();
  });

  it('renders all range empty state and weekly aggregated buckets for multi-month history', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ActivityChart sessions={[]} breaks={[]} range="all" now={DEC_27} />,
    );

    expect(screen.getByText('All time')).toBeInTheDocument();
    expect(
      screen.getByText('Start a focus timer or take a break to fill this chart.'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(14);

    const sessions = [
      timed(new Date(2026, 9, 20, 9, 0), 60),
      booked(new Date(2026, 11, 15, 9, 0), 50),
      booked(new Date(2026, 11, 17, 10, 0), 0),
      timed(new Date(2026, 11, 27, 10, 0), 40),
    ];
    const breaks = [makeBreak('bw1', new Date(2026, 11, 15, 10, 0), 12 * 60)];

    rerender(<ActivityChart sessions={sessions} breaks={breaks} range="all" now={DEC_27} />);

    expect(screen.getByText(/Avg .*\/week/)).toBeInTheDocument();
    const weekButtons = screen.getAllByRole('button');
    expect(weekButtons).toHaveLength(10);

    const dec14WeekButton = weekButtons[8];
    expect(dec14WeekButton).toBeDefined();
    await user.hover(dec14WeekButton!);

    const popover = screen.getByRole('tooltip');
    expect(within(popover).getByText('Week of Dec 14 to Dec 20')).toBeInTheDocument();
    expect(within(popover).getByText('50 min')).toBeInTheDocument();
    expect(within(popover).getByText('1 session')).toBeInTheDocument();
    expect(within(popover).getByText('1/2 booked kept')).toBeInTheDocument();
    expect(within(popover).getByText('12 min · 1 break')).toBeInTheDocument();
  });

  it('keeps multi-part y-axis labels like 1 h 30 min on a single line', () => {
    const sessions = [timed(new Date(2026, 11, 27, 10, 0), 80)];
    render(<ActivityChart sessions={sessions} breaks={[]} range="7d" now={DEC_27} />);
    const topTick = screen.getByText('1 h 30 min');
    expect(topTick.parentElement).toHaveClass('whitespace-nowrap');
    expect(topTick.parentElement).toHaveClass('min-w-12');
  });
});
