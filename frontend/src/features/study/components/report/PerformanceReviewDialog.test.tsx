import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import type { StudyReviewResponse } from '../../model/reportTypes';
import { createReportStorage } from '../../state/reportStorage';
import { setReportStorage, useStudyReportStore } from '../../state/studyReportStore';
import { useStudyStore } from '../../state/studyStore';
import { booked, daysAgo, NOON } from '../../testing/fixtures';
import { PerformanceReviewDialog } from './PerformanceReviewDialog';

const postAiJson = vi.hoisted(() => vi.fn());
const useLoadAssistantAccount = vi.hoisted(() => vi.fn());
const saveFile = vi.hoisted(() => vi.fn());

vi.mock('@/features/ai', () => ({
  ModelPicker: ({
    value,
    onValueChange,
  }: {
    value?: string;
    onValueChange?: (id: string) => void;
  }) => (
    <button type="button" onClick={() => onValueChange?.('free-gemma')}>
      Model: {value}
    </button>
  ),
  postAiJson,
  streamAiSse: vi.fn(),
  useLoadAssistantAccount,
}));

vi.mock('@/shared/lib/shareFiles', () => ({
  saveFile,
}));

function makeResponse(title: string): StudyReviewResponse {
  return {
    resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
    report: {
      title,
      dataSufficiency: 'limited',
      dataNotice: 'Only 1 session recorded so far.',
      profileOverview: 'Focused start on Linear Algebra with solid pacing.',
      comparisonToPrevious: null,
      highlights: [
        {
          category: 'strength',
          title: 'Clean start',
          evidence: '1 of 1 session kept',
          detail: 'You finished the booked block.',
          action: 'Repeat the same time slot tomorrow.',
        },
      ],
      charts: [
        {
          kind: 'bar',
          title: 'Minutes by subject',
          unit: 'min',
          items: [{ label: 'Maths', value: 50, tone: 'studied' }],
        },
      ],
      closingQuote: {
        leadIn: 'But remember...',
        quote: 'Well begun is half done.',
        author: 'Aristotle',
      },
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
  setReportStorage(createReportStorage(crypto.randomUUID()));
  useStudyReportStore.getState().clear();
  useStudyStore.setState({
    status: 'ready',
    sessions: [booked(daysAgo(0, 9), 50, { plannedMinutes: 60 })],
    breaks: [],
    source: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
  useStudyReportStore.getState().clear();
  postAiJson.mockReset();
  useLoadAssistantAccount.mockReset();
  saveFile.mockReset();
});

describe('PerformanceReviewDialog', () => {
  it('loads assistant account, generates a report, displays editorial sections, downloads HTML, and toggles chat', async () => {
    const user = userEvent.setup();
    postAiJson.mockResolvedValueOnce(makeResponse('Sharp morning start'));

    render(
      <TooltipProvider>
        <PerformanceReviewDialog onClose={vi.fn()} />
      </TooltipProvider>,
    );

    expect(useLoadAssistantAccount).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'New review' })).toBeNull();
    expect(screen.getByText(/1 session/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Generate report' }));

    expect(await screen.findByText('Sharp morning start')).toBeInTheDocument();
    expect(
      screen.getByText('Focused start on Linear Algebra with solid pacing.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Only 1 session recorded so far\./)).toBeInTheDocument();
    expect(screen.getByText('But remember...')).toBeInTheDocument();
    expect(screen.getByText(/Aristotle/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Download HTML' }));
    expect(saveFile).toHaveBeenCalledTimes(1);
    const [, filename] = saveFile.mock.calls[0] as [Blob, string];
    expect(filename).toMatch(/^innki-study-review-sharp-morning-start-.*\.html$/);

    await user.click(screen.getAllByRole('button', { name: /Talk about your results/ })[0]!);
    expect(
      screen.getByRole('textbox', { name: 'Ask about your performance review' }),
    ).toBeInTheDocument();
  });

  it('shows non-blocking background notice and cancel control while generating', async () => {
    const user = userEvent.setup();
    postAiJson.mockImplementationOnce(
      (_path: string, _body: unknown, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );

    render(
      <TooltipProvider>
        <PerformanceReviewDialog onClose={vi.fn()} />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Generate report' }));
    expect(
      screen.getByText(/You can close this dialog and keep working in InnKI/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Generate report' })).toBeInTheDocument();
    });
  });

  it('auto-switches to the newly completed report when reopened mid-generation', async () => {
    let resolveResponse!: (value: StudyReviewResponse) => void;
    postAiJson.mockImplementationOnce(
      () =>
        new Promise<StudyReviewResponse>((resolve) => {
          resolveResponse = resolve;
        }),
    );

    const pending = useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });

    render(
      <TooltipProvider>
        <PerformanceReviewDialog onClose={vi.fn()} />
      </TooltipProvider>,
    );

    expect(
      screen.getByText(/You can close this dialog and keep working in InnKI/),
    ).toBeInTheDocument();

    resolveResponse(makeResponse('Background finished report'));
    await pending;

    expect(await screen.findByText('Background finished report')).toBeInTheDocument();
  });

  it('opens a requested reportId once reports finish loading asynchronously', async () => {
    render(
      <TooltipProvider>
        <PerformanceReviewDialog reportId="async-rep" onClose={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByRole('button', { name: 'Generate report' })).toBeInTheDocument();

    const response = makeResponse('Loaded asynchronously');
    const storage = createReportStorage(crypto.randomUUID());
    await storage.save({
      id: 'async-rep',
      accountId: null,
      createdAt: NOON.toISOString(),
      rangeLabel: 'All sessions',
      fromDate: null,
      toDate: null,
      requestedModel: 'auto',
      resolvedModel: response.resolvedModel,
      analytics: {
        totals: {
          focusMinutes: 50,
          breakMinutes: 0,
          focusSharePct: 100,
          activeDays: 1,
          currentStreak: 1,
          longestStreak: 1,
          sessionCount: 1,
          bookedCount: 1,
          keptCount: 1,
          missedCount: 0,
          partlyCount: 0,
          followThroughPct: 100,
          avgSessionMinutes: 50,
          plannedVsActualRatio: 1,
        },
        subjects: [],
        timeOfDay: [],
        hours: [],
        bestHour: null,
        worstHour: null,
        daysOfWeek: [],
        plans: [],
        breaks: {
          totalCount: 0,
          totalMinutes: 0,
          avgMinutes: 0,
          plannedCount: 0,
          midSessionCount: 0,
          standaloneCount: 0,
          onTargetPct: null,
          avgOverrunMinutes: null,
          breaksPerFocusHour: null,
        },
        reflections: [],
        dataQuality: 'sparse',
      },
      report: response.report,
      chat: [],
    });
    setReportStorage(storage);
    await useStudyReportStore.getState().load(null);

    expect(await screen.findByText('Loaded asynchronously')).toBeInTheDocument();
  });
});
