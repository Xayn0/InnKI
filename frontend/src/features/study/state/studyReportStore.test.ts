import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/shared/ui/toastStore';
import type { StudyChatEvent, StudyReportPayload, StudyReviewResponse } from '../model/reportTypes';
import { booked, daysAgo, NOON } from '../testing/fixtures';
import { useNotebookStore } from './notebookStore';
import { createReportStorage } from './reportStorage';
import { useStudyDialogStore } from './studyDialogStore';
import { setReportStorage, useStudyReportStore } from './studyReportStore';
import { useStudyStore } from './studyStore';

const postAiJson = vi.hoisted(() => vi.fn());
const streamAiSse = vi.hoisted(() => vi.fn());

vi.mock('@/features/ai', () => ({
  postAiJson,
  streamAiSse,
}));

function makePayload(title: string): StudyReportPayload {
  return {
    title,
    dataSufficiency: 'limited',
    dataNotice: 'Small sample size so far.',
    profileOverview: 'Consistent morning starts with room to tighten breaks.',
    comparisonToPrevious: null,
    highlights: [
      {
        category: 'strength',
        title: 'Strong morning habit',
        evidence: '2 of 2 morning blocks kept',
        detail: 'Morning bookings have high follow-through.',
        action: 'Keep booking core work before noon.',
      },
    ],
    charts: [],
    closingQuote: {
      leadIn: 'But remember...',
      quote: 'Small deeds done are better than great deeds planned.',
      author: 'Peter Marshall',
    },
  };
}

async function* fakeStream(events: StudyChatEvent[]): AsyncGenerator<StudyChatEvent, void> {
  for (const event of events) {
    yield event;
  }
}

beforeEach(() => {
  setReportStorage(createReportStorage(crypto.randomUUID()));
  useStudyReportStore.getState().clear();
  useToastStore.setState({ toasts: [] });
  useStudyDialogStore.setState({ dialog: null });
  useStudyStore.setState({
    status: 'ready',
    sessions: [booked(daysAgo(1, 9), 50, { notebookId: 'math', plannedMinutes: 60 })],
    breaks: [],
    source: null,
  });
  useNotebookStore.setState({
    notebooks: [{ id: 'math', name: 'Maths' }],
  });
});

afterEach(() => {
  useStudyReportStore.getState().clear();
  postAiJson.mockReset();
  streamAiSse.mockReset();
});

describe('useStudyReportStore', () => {
  it('generates, persists multiple reports without wiping history, and fires a toast with Open report action', async () => {
    const firstResponse: StudyReviewResponse = {
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('First review'),
    };
    const secondResponse: StudyReviewResponse = {
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Second review'),
    };
    postAiJson.mockResolvedValueOnce(firstResponse).mockResolvedValueOnce(secondResponse);

    await useStudyReportStore.getState().load('user-1');
    const first = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    const second = await useStudyReportStore.getState().generateReport({
      fromDate: '2026-12-16',
      toDate: '2026-12-23',
      model: 'auto',
      now: NOON,
    });

    expect(first?.report.title).toBe('First review');
    expect(second?.report.title).toBe('Second review');
    expect(useStudyReportStore.getState().reports).toHaveLength(2);
    expect(postAiJson.mock.calls[1]?.[1]).toMatchObject({
      previousReports: [expect.objectContaining({ title: 'First review' })],
    });

    const latestToast = useToastStore.getState().toasts.at(-1);
    expect(latestToast?.message).toBe('Performance review ready');
    expect(latestToast?.description).toBe('Second review');
    latestToast?.action?.onClick();
    expect(useStudyDialogStore.getState().dialog).toEqual({
      type: 'performance-review',
      reportId: second?.id,
    });

    useStudyReportStore.getState().clear();
    await useStudyReportStore.getState().load('user-1');
    expect(useStudyReportStore.getState().reports.map((item) => item.report.title)).toEqual([
      'Second review',
      'First review',
    ]);
  });

  it('streams chat replies and persists the thread per report across reloads', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Chat-enabled review'),
    });
    streamAiSse.mockImplementationOnce(() =>
      fakeStream([
        { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } },
        { type: 'message.delta', text: 'Try ' },
        { type: 'message.delta', text: 'shorter blocks.' },
        { type: 'run.completed', text: 'Try shorter blocks.' },
      ]),
    );

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    expect(created).not.toBeNull();

    await useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'What should I change next week?');

    const inStore = useStudyReportStore.getState().reports.find((item) => item.id === created!.id);
    expect(inStore?.chat.map((turn) => [turn.role, turn.text])).toEqual([
      ['user', 'What should I change next week?'],
      ['assistant', 'Try shorter blocks.'],
    ]);

    useStudyReportStore.getState().clear();
    await useStudyReportStore.getState().load(null);
    const reloaded = useStudyReportStore.getState().reports.find((item) => item.id === created!.id);
    expect(reloaded?.chat).toHaveLength(2);
    expect(reloaded?.chat[1]?.text).toBe('Try shorter blocks.');
  });

  it('isolates reports by accountId and deletes individual reports cleanly', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Account A review'),
    });

    await useStudyReportStore.getState().load('account-a');
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    expect(useStudyReportStore.getState().reports).toHaveLength(1);

    await useStudyReportStore.getState().load('account-b');
    expect(useStudyReportStore.getState().reports).toEqual([]);

    await useStudyReportStore.getState().load('account-a');
    expect(useStudyReportStore.getState().reports).toHaveLength(1);

    await useStudyReportStore.getState().deleteReport(created!.id);
    expect(useStudyReportStore.getState().reports).toEqual([]);
  });

  it('supports cancelling an in-flight report generation', async () => {
    postAiJson.mockImplementationOnce(
      (_path: string, _body: unknown, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );

    await useStudyReportStore.getState().load(null);
    const pending = useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    expect(useStudyReportStore.getState().generating).toBe(true);

    useStudyReportStore.getState().cancelGeneration();
    const result = await pending;
    expect(result).toBeNull();
    expect(useStudyReportStore.getState().generating).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});
