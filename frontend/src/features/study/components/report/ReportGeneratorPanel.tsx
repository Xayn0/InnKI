import { Sparkles, X } from 'lucide-react';
import { useMemo } from 'react';
import { ModelPicker } from '@/features/ai';
import { cn } from '@/shared/lib/cn';
import { Button, Input, Spinner } from '@/shared/ui';
import { addDays, dayKey, formatMinutes } from '../../model/days';
import { filterSessionsInRange, formatRangeLabel } from '../../model/reportData';
import { useStudyReportStore } from '../../state/studyReportStore';
import { useStudyStore } from '../../state/studyStore';

interface ReportGeneratorPanelProps {
  fromDate: string;
  toDate: string;
  model: string;
  now: Date;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
  onModelChange: (modelId: string) => void;
  onGenerate: () => void;
}

export function ReportGeneratorPanel({
  fromDate,
  toDate,
  model,
  now,
  onFromDateChange,
  onToDateChange,
  onModelChange,
  onGenerate,
}: ReportGeneratorPanelProps) {
  const sessions = useStudyStore((state) => state.sessions);
  const generating = useStudyReportStore((state) => state.generating);
  const generatingRangeLabel = useStudyReportStore((state) => state.generatingRangeLabel);
  const generationError = useStudyReportStore((state) => state.generationError);
  const cancelGeneration = useStudyReportStore((state) => state.cancelGeneration);

  const normalizedFrom = fromDate.trim() || null;
  const normalizedTo = toDate.trim() || null;
  const isInvalidOrder = Boolean(normalizedFrom && normalizedTo && normalizedFrom > normalizedTo);
  const isAllSessions = normalizedFrom === null && normalizedTo === null;
  const todayKey = dayKey(now);
  const last7From = dayKey(addDays(now, -6));
  const last30From = dayKey(addDays(now, -29));

  const matchingSessions = useMemo(
    () =>
      isInvalidOrder
        ? []
        : filterSessionsInRange(sessions, { fromDate: normalizedFrom, toDate: normalizedTo }, now),
    [sessions, normalizedFrom, normalizedTo, now, isInvalidOrder],
  );
  const focusMinutes = useMemo(
    () => Math.round(matchingSessions.reduce((sum, item) => sum + item.studiedSeconds, 0) / 60),
    [matchingSessions],
  );
  const rangeLabel = formatRangeLabel({ fromDate: normalizedFrom, toDate: normalizedTo });

  const isLast7 = normalizedFrom === last7From && normalizedTo === todayKey;
  const isLast30 = normalizedFrom === last30From && normalizedTo === todayKey;

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 p-5 sm:p-6">
      <div className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-fg-muted uppercase">
          New performance review
        </p>
        <h3 className="text-lg font-semibold text-fg">
          Review how your studying is actually going
        </h3>
        <p className="text-xs leading-relaxed text-fg-muted">
          InnKI analyzes your focus time, subject follow-through, best and worst hours, study plans,
          breaks, and Look-back notes. Earlier reports stay saved and are compared automatically.
        </p>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={isAllSessions ? 'primary' : 'secondary'}
            onClick={() => {
              onFromDateChange('');
              onToDateChange('');
            }}
          >
            All sessions
          </Button>
          <Button
            size="sm"
            variant={isLast7 ? 'primary' : 'secondary'}
            onClick={() => {
              onFromDateChange(last7From);
              onToDateChange(todayKey);
            }}
          >
            Last 7d
          </Button>
          <Button
            size="sm"
            variant={isLast30 ? 'primary' : 'secondary'}
            onClick={() => {
              onFromDateChange(last30From);
              onToDateChange(todayKey);
            }}
          >
            Last 30d
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium text-fg-muted">
            <span>From</span>
            <Input
              type="date"
              aria-label="From date"
              value={fromDate}
              max={todayKey}
              onChange={(event) => onFromDateChange(event.target.value)}
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-fg-muted">
            <span>To</span>
            <Input
              type="date"
              aria-label="To date"
              value={toDate}
              max={todayKey}
              onChange={(event) => onToDateChange(event.target.value)}
            />
          </label>
        </div>

        <div
          className={cn(
            'rounded-lg border px-3 py-2 text-xs',
            isInvalidOrder
              ? 'border-danger/40 bg-danger-soft text-fg'
              : 'border-border bg-surface-raised text-fg-muted',
          )}
        >
          {isInvalidOrder ? (
            'The start date must be on or before the end date.'
          ) : (
            <span className="tabular-nums">
              <strong className="font-semibold text-fg">
                {matchingSessions.length} {matchingSessions.length === 1 ? 'session' : 'sessions'}
              </strong>{' '}
              ({formatMinutes(focusMinutes)} focus) in {rangeLabel}.
              {matchingSessions.length < 4 &&
                ' You can still generate a review — InnKI will be honest about sparse data.'}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-fg">Model</p>
          <p className="text-[11px] text-fg-muted">
            Uses your connected AI account or InnKI’s free models.
          </p>
        </div>
        <ModelPicker value={model} onValueChange={onModelChange} />
      </div>

      {generating ? (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-ai-border bg-ai-soft p-4 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <Spinner className="mt-0.5 text-accent" />
            <div className="space-y-1">
              <p className="font-medium text-fg">
                Generating your report for {generatingRangeLabel ?? rangeLabel}…
              </p>
              <p className="text-xs leading-relaxed text-fg-muted">
                You can close this dialog and keep working in InnKI — generation continues in the
                background and a notification will open your report when ready.
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onClick={cancelGeneration}>
              <X aria-hidden className="size-3.5" />
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="primary" disabled={isInvalidOrder} onClick={onGenerate}>
            <Sparkles aria-hidden className="size-4" />
            Generate report
          </Button>
        </div>
      )}

      {generationError && !generating && (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-fg"
        >
          {generationError}
        </div>
      )}
    </div>
  );
}
