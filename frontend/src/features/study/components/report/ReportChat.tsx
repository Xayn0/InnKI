import { RotateCcw, Send, Square, X } from 'lucide-react';
import { type KeyboardEvent, useCallback, useState } from 'react';
import { ModelPicker } from '@/features/ai';
import { cn } from '@/shared/lib/cn';
import { Button, Spinner, Textarea } from '@/shared/ui';
import type { StoredStudyReport } from '../../model/reportTypes';
import { MAX_CHAT_USER_CHARS, useStudyReportStore } from '../../state/studyReportStore';

const STARTER_PROMPTS = [
  'What is the single highest-impact habit I should change next week?',
  'Which subject or time of day is dragging down my follow-through?',
  'Suggest a realistic study plan and break rhythm based on my sessions.',
] as const;

const CHAT_COUNTER_THRESHOLD = 5_000;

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
  const dismissChatError = useStudyReportStore((state) => state.dismissChatError);
  const isStreaming = stream?.isStreaming ?? false;
  const pendingUserText = stream?.pendingUserText ?? '';
  const messageCount = report.chat.length;
  const streamingText = stream?.streamingText ?? '';
  const showEmptyState = report.chat.length === 0 && !isStreaming && !pendingUserText;

  const scrollerRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      if (messageCount > 0 || streamingText !== '' || pendingUserText !== '') {
        el.scrollTop = el.scrollHeight;
      }
    },
    [messageCount, streamingText, pendingUserText],
  );

  const hasUnsentError = Boolean(stream?.error && pendingUserText);
  const submit = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming || hasUnsentError) return;
    if (trimmed.length <= MAX_CHAT_USER_CHARS) setDraft('');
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
        {showEmptyState ? (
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
            {pendingUserText && (
              <div
                className={cn(
                  'ml-8 self-end rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-fg',
                  stream?.error ? 'border border-danger/40 bg-accent-soft/70' : 'bg-accent-soft',
                )}
              >
                <p className="mb-1 text-[11px] font-medium text-fg-muted">
                  {stream?.error ? 'You · Not sent' : 'You'}
                </p>
                <p className="wrap-anywhere">{pendingUserText}</p>
              </div>
            )}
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
            className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-fg"
          >
            <p className="min-w-0 flex-1 wrap-anywhere">{stream.error}</p>
            <div className="flex shrink-0 items-center gap-1.5">
              {pendingUserText && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void sendChatMessage(report.id, model, pendingUserText)}
                >
                  <RotateCcw aria-hidden className="size-3.5" />
                  Retry
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => dismissChatError(report.id)}>
                <X aria-hidden className="size-3.5" />
                Dismiss
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-border bg-surface-raised p-3 sm:px-5">
        <div className="mx-auto max-w-2xl space-y-2">
          <Textarea
            value={draft}
            minRows={2}
            maxRows={5}
            maxLength={MAX_CHAT_USER_CHARS}
            aria-label="Ask about your performance review"
            placeholder={
              hasUnsentError
                ? 'Retry or dismiss the unsent question first…'
                : 'Ask a follow-up question about your study habits…'
            }
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isStreaming || hasUnsentError}
          />
          {draft.length >= CHAT_COUNTER_THRESHOLD && (
            <p
              className={cn(
                'text-right text-[11px] tabular-nums',
                draft.length > MAX_CHAT_USER_CHARS ? 'text-danger' : 'text-fg-muted',
              )}
            >
              {draft.length.toLocaleString()} / {MAX_CHAT_USER_CHARS.toLocaleString()}
            </p>
          )}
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
                disabled={!draft.trim() || hasUnsentError}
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
