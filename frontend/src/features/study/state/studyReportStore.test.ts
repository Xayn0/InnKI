import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/shared/ui/toastStore';
import type {
  StudyChatEvent,
  StudyChatRequest,
  StudyReportPayload,
  StudyReviewResponse,
} from '../model/reportTypes';
import { booked, daysAgo, NOON } from '../testing/fixtures';
import { useNotebookStore } from './notebookStore';
import { createReportStorage } from './reportStorage';
import { useStudyDialogStore } from './studyDialogStore';
import {
  MAX_CHAT_TURN_CHARS,
  MAX_CHAT_USER_CHARS,
  setReportStorage,
  useStudyReportStore,
} from './studyReportStore';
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
  it('generates, persists multiple reports without wiping history, and fires a toast when dialog is closed', async () => {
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

  it('suppresses the ready toast when the performance review dialog is already open', async () => {
    useStudyDialogStore.setState({ dialog: { type: 'performance-review' } });
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('In-dialog review'),
    });

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });

    expect(created?.report.title).toBe('In-dialog review');
    expect(useToastStore.getState().toasts).toEqual([]);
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

  it('rejects chat messages over 6,000 chars without persisting or streaming', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Length guard review'),
    });

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });

    await useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'a'.repeat(MAX_CHAT_USER_CHARS + 1));

    expect(streamAiSse).not.toHaveBeenCalled();
    expect(useStudyReportStore.getState().reports[0]?.chat).toEqual([]);
    expect(useStudyReportStore.getState().chatStreams[created!.id]?.error).toMatch(/6,000/);
    expect(
      useStudyReportStore.getState().chatStreams[created!.id]?.pendingUserText,
    ).toBeUndefined();
  });

  it('clamps stored assistant replies and serialized history turns to 12,000 chars', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Turn clamp review'),
    });

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });

    useStudyReportStore.setState((state) => ({
      reports: state.reports.map((item) =>
        item.id === created!.id
          ? {
              ...item,
              chat: [
                {
                  id: 'legacy-1',
                  role: 'assistant',
                  text: 'z'.repeat(MAX_CHAT_TURN_CHARS + 500),
                  createdAt: NOON.toISOString(),
                },
              ],
            }
          : item,
      ),
    }));

    const oversizedReply = 'r'.repeat(MAX_CHAT_TURN_CHARS + 400);
    streamAiSse.mockImplementationOnce(() =>
      fakeStream([
        { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } },
        { type: 'run.completed', text: oversizedReply },
      ]),
    );

    await useStudyReportStore.getState().sendChatMessage(created!.id, 'auto', 'Follow up');

    const sentPayload = streamAiSse.mock.calls[0]?.[1] as StudyChatRequest;
    expect(sentPayload.history[0]?.text.length).toBe(MAX_CHAT_TURN_CHARS);

    const savedChat = useStudyReportStore.getState().reports[0]?.chat ?? [];
    expect(savedChat.at(-1)?.role).toBe('assistant');
    expect(savedChat.at(-1)?.text.length).toBe(MAX_CHAT_TURN_CHARS);
  });

  it('keeps zero duplicate user bubbles across failed chat attempts and clean retry', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Retry safety review'),
    });
    streamAiSse
      .mockImplementationOnce(() =>
        fakeStream([
          { type: 'run.failed', error: { code: 'upstream', message: 'Temporary error' } },
        ]),
      )
      .mockImplementationOnce(() =>
        fakeStream([
          { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } },
          { type: 'run.completed', text: 'Recovered answer.' },
        ]),
      );

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });

    await useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'Why did nights fail?');

    expect(useStudyReportStore.getState().reports[0]?.chat).toEqual([]);
    expect(useStudyReportStore.getState().chatStreams[created!.id]).toEqual({
      isStreaming: false,
      streamingText: '',
      pendingUserText: 'Why did nights fail?',
      error: 'Temporary error',
    });

    await useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'Why did nights fail?');

    expect(useStudyReportStore.getState().chatStreams[created!.id]).toBeUndefined();
    expect(
      useStudyReportStore.getState().reports[0]?.chat.map((turn) => [turn.role, turn.text]),
    ).toEqual([
      ['user', 'Why did nights fail?'],
      ['assistant', 'Recovered answer.'],
    ]);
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

  it('preserves pending user question when Stop is clicked and protects unsent errors from overwrite', async () => {
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Stop safety review'),
    });
    streamAiSse.mockImplementationOnce(
      (_path: string, _body: unknown, { signal }: { signal: AbortSignal }) =>
        (async function* () {
          yield { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } };
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        })(),
    );

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    const sendPromise = useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'Keep this question?');
    useStudyReportStore.getState().cancelChat(created!.id);
    await sendPromise;

    expect(useStudyReportStore.getState().chatStreams[created!.id]).toEqual({
      isStreaming: false,
      streamingText: '',
      pendingUserText: 'Keep this question?',
      error: 'Reply stopped. Retry or dismiss to continue.',
    });

    await useStudyReportStore.getState().sendChatMessage(created!.id, 'auto', 'Different question');
    expect(useStudyReportStore.getState().chatStreams[created!.id]?.pendingUserText).toBe(
      'Keep this question?',
    );
    expect(streamAiSse).toHaveBeenCalledTimes(1);
  });

  it('reconciles a committed local save even if Stop is clicked while saving', async () => {
    const baseStorage = createReportStorage();
    let resolveSave!: () => void;
    let notifySaveStarted!: () => void;
    const saveStarted = new Promise<void>((resolve) => {
      notifySaveStarted = resolve;
    });
    let interceptNext = false;
    setReportStorage({
      ...baseStorage,
      save: async (report) => {
        await baseStorage.save(report);
        if (interceptNext) {
          interceptNext = false;
          notifySaveStarted();
          await new Promise<void>((resolve) => {
            resolveSave = resolve;
          });
        }
      },
    });
    postAiJson.mockResolvedValueOnce({
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      report: makePayload('Save race review'),
    });
    streamAiSse.mockImplementationOnce(() =>
      (async function* (): AsyncGenerator<StudyChatEvent> {
        yield { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } };
        yield { type: 'run.completed', text: 'Final saved answer.' };
      })(),
    );

    await useStudyReportStore.getState().load(null);
    const created = await useStudyReportStore.getState().generateReport({
      fromDate: null,
      toDate: null,
      model: 'auto',
      now: NOON,
    });
    interceptNext = true;
    const sendPromise = useStudyReportStore
      .getState()
      .sendChatMessage(created!.id, 'auto', 'Save race question?');
    await saveStarted;
    useStudyReportStore.getState().cancelChat(created!.id);
    resolveSave();
    await sendPromise;

    expect(useStudyReportStore.getState().chatStreams[created!.id]).toBeUndefined();
    expect(
      useStudyReportStore.getState().reports[0]?.chat.map((turn) => [turn.role, turn.text]),
    ).toEqual([
      ['user', 'Save race question?'],
      ['assistant', 'Final saved answer.'],
    ]);
  });
});
