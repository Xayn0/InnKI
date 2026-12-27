import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repositories, StudySession } from '@/services/persistence';
import { TooltipProvider } from '@/shared/ui';
import { useToastStore } from '@/shared/ui/toastStore';
import { useNotebookStore } from '../../state/notebookStore';
import { useStudyDialogStore } from '../../state/studyDialogStore';
import { useStudyReportStore } from '../../state/studyReportStore';
import { useStudyStore } from '../../state/studyStore';
import { booked, daysAgo, NOON } from '../../testing/fixtures';
import { StudyDashboard } from './StudyDashboard';

const user = userEvent.setup();

function setup(sessions: StudySession[]) {
  const study = {
    addSession: async () => {},
    updateSession: async () => {},
    deleteSession: async () => {},
  };
  useStudyStore.setState({
    status: 'ready',
    sessions,
    breaks: [],
    source: { study } as unknown as Repositories,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
  useToastStore.setState({ toasts: [] });
  useStudyDialogStore.setState({ dialog: null });
  useStudyReportStore.getState().clear();
  useNotebookStore.setState({
    notebooks: [{ id: 'math', name: 'Maths' }],
    create: async (name) => ({ id: 'new-nb', name }),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StudyDashboard', () => {
  it('shows summary stats and schedule when collapsed, and expands full charts on request', async () => {
    const onToggleStats = vi.fn();
    setup([
      booked(new Date(2026, 11, 24, 10, 0), 0, { title: 'Linear algebra', plannedMinutes: 60 }),
    ]);

    const { rerender } = render(
      <TooltipProvider>
        <StudyDashboard isStatsExpanded={false} onToggleStats={onToggleStats} scrollTrigger={0} />
      </TooltipProvider>,
    );

    expect(screen.getByText('Focus time')).toBeInTheDocument();
    expect(screen.getByText('Break time')).toBeInTheDocument();
    expect(screen.getByText('Focus ratio')).toBeInTheDocument();
    expect(screen.getByText('Follow-through')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Study schedule' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Daily focus & breaks' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Breaks tracker' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Did you show up?' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Expand statistics' }));
    expect(onToggleStats).toHaveBeenCalledWith(true);

    rerender(
      <TooltipProvider>
        <StudyDashboard isStatsExpanded onToggleStats={onToggleStats} scrollTrigger={0} />
      </TooltipProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Daily focus & breaks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Breaks tracker' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Did you show up?' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show less' }));
    expect(onToggleStats).toHaveBeenCalledWith(false);
  });

  it('switches schedule views, reflects duration proportionally, and cancels with undo', async () => {
    const shortSession = booked(new Date(2026, 11, 24, 10, 0), 0, {
      title: 'Quick drill',
      plannedMinutes: 30,
    });
    const longSession = booked(new Date(2026, 11, 24, 14, 0), 0, {
      title: 'Deep proofs',
      plannedMinutes: 120,
    });
    setup([shortSession, longSession]);

    render(
      <TooltipProvider>
        <StudyDashboard isStatsExpanded={false} onToggleStats={vi.fn()} scrollTrigger={0} />
      </TooltipProvider>,
    );

    const schedule = screen.getByRole('region', { name: 'Study schedule' });
    const shortBar = within(schedule).getByRole('button', { name: /to .* · Quick drill · 30 min/ });
    const longBar = within(schedule).getByRole('button', { name: /to .* · Deep proofs · 2 h/ });
    expect(shortBar).toHaveAttribute('data-duration-minutes', '30');
    expect(longBar).toHaveAttribute('data-duration-minutes', '120');
    const parseWidth = (el: HTMLElement) =>
      Number.parseFloat(/([\d.]+)%/.exec(el.style.width)?.[1] ?? '0');
    expect(parseWidth(longBar)).toBeGreaterThan(parseWidth(shortBar) * 3);

    await user.click(within(schedule).getByRole('radio', { name: 'Calendar' }));
    expect(within(schedule).getByText('December 2026')).toBeInTheDocument();
    expect(within(schedule).getAllByText('Quick drill').length).toBeGreaterThan(0);

    await user.click(within(schedule).getByRole('radio', { name: 'All booked' }));
    expect(within(schedule).getByRole('heading', { name: 'Upcoming (2)' })).toBeInTheDocument();

    const [firstCancel] = within(schedule).getAllByRole('button', { name: 'Cancel' });
    expect(firstCancel).toBeDefined();
    await user.click(firstCancel!);

    await waitFor(() => expect(useStudyStore.getState().sessions).toHaveLength(1));
    const latestToast = useToastStore.getState().toasts.at(-1);
    expect(latestToast?.message).toBe('Cancelled “Quick drill”');
    expect(latestToast?.action?.label).toBe('Undo');

    latestToast?.action?.onClick();
    await waitFor(() => expect(useStudyStore.getState().sessions).toHaveLength(2));
  });

  it('opens the performance review dialog from the statistics header', async () => {
    setup([]);
    render(
      <TooltipProvider>
        <StudyDashboard isStatsExpanded={false} onToggleStats={vi.fn()} scrollTrigger={0} />
      </TooltipProvider>,
    );

    const button = screen.getByRole('button', { name: 'Performance review' });
    await user.click(button);
    expect(useStudyDialogStore.getState().dialog).toEqual({ type: 'performance-review' });
  });

  it('reconciles TimesOfDay overflow marks and rolls extra notebooks into Other', () => {
    const notebooks = Array.from({ length: 8 }, (_, index) => ({
      id: `nb-${index}`,
      name: `Subject ${index + 1}`,
    }));
    useNotebookStore.setState({ notebooks });

    const manyMorning = Array.from({ length: 16 }, (_, index) =>
      booked(daysAgo(1 + (index % 5), 9), index % 2 === 0 ? 30 : 0, {
        notebookId: `nb-${index % 8}`,
        plannedMinutes: 30,
      }),
    );
    setup(manyMorning);

    render(
      <TooltipProvider>
        <StudyDashboard isStatsExpanded onToggleStats={vi.fn()} scrollTrigger={0} />
      </TooltipProvider>,
    );

    const timesSection = screen.getByRole('region', { name: 'When you show up' });
    expect(within(timesSection).getByText('+2 earlier')).toBeInTheDocument();
    expect(within(timesSection).getByText('8 of 16')).toBeInTheDocument();

    const notebookSection = screen.getByRole('region', { name: 'Where your time went' });
    expect(within(notebookSection).getByText('Other (2 notebooks)')).toBeInTheDocument();
  });
});
