import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { buildStudyAnalyticsDigest } from '../../model/reportData';
import type { StoredStudyReport, StudyChatEvent } from '../../model/reportTypes';
import { createReportStorage } from '../../state/reportStorage';
import { setReportStorage, useStudyReportStore } from '../../state/studyReportStore';
import { NOON } from '../../testing/fixtures';
import { ReportChat } from './ReportChat';

const streamAiSse = vi.hoisted(() => vi.fn());

vi.mock('@/features/ai', () => ({
  ModelPicker: ({
    value,
    onValueChange,
  }: {
    value?: string;
    onValueChange?: (id: string) => void;
  }) => (
    <button type="button" onClick={() => onValueChange?.('claude-sonnet')}>
      Model: {value}
    </button>
  ),
  postAiJson: vi.fn(),
  streamAiSse,
  useLoadAssistantAccount: vi.fn(),
}));

async function* mockChatStream(events: StudyChatEvent[]): AsyncGenerator<StudyChatEvent, void> {
  for (const event of events) {
    yield event;
  }
}

function makeReport(): StoredStudyReport {
  return {
    id: 'rep-chat-1',
    accountId: null,
    createdAt: NOON.toISOString(),
    rangeLabel: 'All sessions',
    fromDate: null,
    toDate: null,
    requestedModel: 'auto',
    resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
    analytics: buildStudyAnalyticsDigest({
      sessions: [],
      breaks: [],
      notebooks: [],
      fromDate: null,
      toDate: null,
      now: NOON,
    }),
    report: {
      title: 'Evening drop-off',
      dataSufficiency: 'limited',
      dataNotice: 'Only a few sessions so far.',
      profileOverview: 'Strong mornings, skipped nights.',
      comparisonToPrevious: null,
      highlights: [
        {
          category: 'warning',
          title: 'Late sessions skipped',
          evidence: '0 of 3 after 21:00',
          detail: 'Energy dips late.',
          action: 'Book earlier.',
        },
      ],
      charts: [],
      closingQuote: {
        leadIn: 'But remember...',
        quote: 'Action is the foundational key to all success.',
        author: 'Pablo Picasso',
      },
    },
    chat: [],
  };
}

function Harness({ onModelChange }: { onModelChange: (modelId: string) => void }) {
  const latest = useStudyReportStore((state) => state.reports[0]);
  if (!latest) return null;
  return (
    <TooltipProvider>
      <ReportChat report={latest} model="auto" onModelChange={onModelChange} />
    </TooltipProvider>
  );
}

beforeEach(() => {
  setReportStorage(createReportStorage(crypto.randomUUID()));
  useStudyReportStore.getState().clear();
});

afterEach(() => {
  useStudyReportStore.getState().clear();
  streamAiSse.mockReset();
});

describe('ReportChat', () => {
  it('sends a question, streams the reply, and renders the saved messages', async () => {
    const user = userEvent.setup();
    const report = makeReport();
    useStudyReportStore.setState({ status: 'ready', reports: [report] });
    streamAiSse.mockImplementationOnce(() =>
      mockChatStream([
        { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } },
        { type: 'message.delta', text: 'Move biology to 10:00.' },
        { type: 'run.completed', text: 'Move biology to 10:00.' },
      ]),
    );

    const onModelChange = vi.fn();
    render(<Harness onModelChange={onModelChange} />);

    const input = screen.getByRole('textbox', { name: 'Ask about your performance review' });
    expect(input).toHaveAttribute('maxlength', '6000');

    await user.type(input, 'When should I study biology?');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('When should I study biology?')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Coach · Auto')).toBeInTheDocument();
      expect(screen.getByText('Move biology to 10:00.')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Model: auto' }));
    expect(onModelChange).toHaveBeenCalledWith('claude-sonnet');
  });

  it('retries a failed message without duplicating user bubbles and supports dismiss', async () => {
    const user = userEvent.setup();
    const report = makeReport();
    useStudyReportStore.setState({ status: 'ready', reports: [report] });
    streamAiSse
      .mockImplementationOnce(() =>
        mockChatStream([
          { type: 'run.failed', error: { code: 'upstream', message: 'Rate limited' } },
        ]),
      )
      .mockImplementationOnce(() =>
        mockChatStream([
          { type: 'run.started', model: { id: 'auto', label: 'Auto', isFree: true } },
          { type: 'run.completed', text: 'Start at 09:00.' },
        ]),
      )
      .mockImplementationOnce(() =>
        mockChatStream([{ type: 'run.failed', error: { code: 'upstream', message: 'Offline' } }]),
      );

    render(<Harness onModelChange={vi.fn()} />);

    const input = screen.getByRole('textbox', { name: 'Ask about your performance review' });
    await user.type(input, 'Best hour for biology?');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Rate limited');
    expect(screen.getAllByText('Best hour for biology?')).toHaveLength(1);
    expect(useStudyReportStore.getState().reports[0]?.chat).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Start at 09:00.')).toBeInTheDocument();
    expect(screen.getAllByText('Best hour for biology?')).toHaveLength(1);
    expect(useStudyReportStore.getState().reports[0]?.chat).toHaveLength(2);

    await user.type(input, 'Second question');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Second question')).toBeNull();
  });

  it('shows a character counter near the 6,000-character limit', () => {
    const report = makeReport();
    useStudyReportStore.setState({ status: 'ready', reports: [report] });
    render(<Harness onModelChange={vi.fn()} />);

    const input = screen.getByRole('textbox', { name: 'Ask about your performance review' });
    fireEvent.change(input, { target: { value: 'a'.repeat(5123) } });
    expect(screen.getByText('5,123 / 6,000')).toBeInTheDocument();
  });
});
