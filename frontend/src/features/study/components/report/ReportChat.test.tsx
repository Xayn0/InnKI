import { render, screen, waitFor } from '@testing-library/react';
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
    function Harness() {
      const latest = useStudyReportStore((state) => state.reports[0]);
      if (!latest) return null;
      return (
        <TooltipProvider>
          <ReportChat report={latest} model="auto" onModelChange={onModelChange} />
        </TooltipProvider>
      );
    }

    render(<Harness />);

    await user.type(
      screen.getByRole('textbox', { name: 'Ask about your performance review' }),
      'When should I study biology?',
    );
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('When should I study biology?')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Coach · Auto')).toBeInTheDocument();
      expect(screen.getByText('Move biology to 10:00.')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Model: auto' }));
    expect(onModelChange).toHaveBeenCalledWith('claude-sonnet');
  });
});
