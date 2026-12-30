import { Send, Square } from 'lucide-react';
import { type KeyboardEvent, useCallback, useState } from 'react';
import { ModelPicker } from '@/features/ai';
import { cn } from '@/shared/lib/cn';
import { Button, Spinner, Textarea } from '@/shared/ui';
import type { StoredStudyReport } from '../../model/reportTypes';
import { useStudyReportStore } from '../../state/studyReportStore';

const STARTER_PROMPTS = [
  'What is the single highest-impact habit I should change next week?',
  'Which subject or time of day is dragging down my follow-through?',
  'Suggest a realistic study plan and break rhythm based on my sessions.',
] as const;

interface ReportChatProps {
  report: StoredStudyReport;
  model: string;
  onModelChange: (modelId: string) => void;
}

export function ReportChat({ report, model, onModelChange }: ReportChatProps) {
  const [draft, setDraft] = useState('');
  const stream = useStudyReportStore((state) => state.chatStreams[report.id]);
  const sendChatMessage = useStudyReportStore((state) => state.sendChatMessage);
  const cancelChat = useStudyReportStore((state) => state.cancelChat);
  const isStreaming = stream?.isStreaming ?? false;
  const messageCount = report.chat.length;
  const streamingText = stream?.streamingText ?? '';

  const scrollerRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      if (messageCount > 0 || streamingText !== '') el.scrollTop = el.scrollHeight;
    },
    [messageCount, streamingText],
  );

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    setDraft('');
    void sendChatMessage(report.id, model, trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit(draft);
    }
  };

  return (
    <section
      aria-label="Talk about your results"
      className="flex min-h-0 flex-1 flex-col bg-surface"
    >
      <div ref={scrollerRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
        {report.chat.length === 0 && !isStreaming ? (
          <div className="mx-auto max-w-xl space-y-4 py-6">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-fg">Talk about your results</h3>
              <p className="text-xs leading-relaxed text-fg-muted">
                Ask anything about “{report.report.title}”. Your coach sees this report, the
                underlying session numbers, and your earlier reviews. This conversation is saved
                with the report.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => submit(prompt)}
                  className="pressable rounded-lg border border-border-strong bg-surface-raised px-3 py-2.5 text-left text-xs text-fg hover:bg-surface-hover pointer-coarse:min-h-10"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-3">
            {report.chat.map((turn) => (
              <div
                key={turn.id}
                className={cn(
                  'rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap',
                  turn.role === 'user'
                    ? 'ml-8 self-end bg-accent-soft text-fg'
                    : 'mr-8 self-start border border-border bg-surface-raised text-fg',
                )}
              >
                <p className="mb-1 text-[11px] font-medium text-fg-muted">
                  {turn.role === 'user'
                    ? 'You'
                    : turn.model
                      ? `Coach · ${turn.model.label}`
                      : 'Coach'}
                </p>
                <p className="wrap-anywhere">{turn.text}</p>
              </div>
            ))}
            {isStreaming && (
              <div className="mr-8 self-start rounded-xl border border-ai-border bg-ai-soft px-3.5 py-2.5 text-sm leading-relaxed text-fg">
                <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-fg-muted">
                  <Spinner className="size-3" />
                  Coach
                </p>
                <p className="whitespace-pre-wrap wrap-anywhere">
                  {stream?.streamingText || 'Thinking through your study data…'}
                </p>
              </div>
            )}
          </div>
        )}

        {stream?.error && (
          <div
            role="alert"
            className="mx-auto max-w-2xl rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-fg"
          >
            {stream.error}
          </div>
        )}
      </div>

      <div className="border-t border-border bg-surface-raised p-3 sm:px-5">
        <div className="mx-auto max-w-2xl space-y-2">
          <Textarea
            value={draft}
            minRows={2}
            maxRows={5}
            aria-label="Ask about your performance review"
            placeholder="Ask a follow-up question about your study habits…"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isStreaming}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ModelPicker value={model} onValueChange={onModelChange} />
            {isStreaming ? (
              <Button variant="secondary" size="sm" onClick={() => cancelChat(report.id)}>
                <Square aria-hidden className="size-3.5" />
                Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={!draft.trim()}
                onClick={() => submit(draft)}
              >
                <Send aria-hidden className="size-3.5" />
                Send
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
