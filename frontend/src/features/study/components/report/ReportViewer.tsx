import { AlertTriangle, MessageSquareText } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { formatDate, formatMinutes } from '../../model/days';
import type {
  HighlightCategory,
  ReportHighlight,
  StoredStudyReport,
} from '../../model/reportTypes';
import { ReportCharts } from './ReportCharts';

const CATEGORY_META: Record<HighlightCategory, { label: string; badgeClass: string }> = {
  strength: { label: 'Strength', badgeClass: 'bg-studied-soft text-studied' },
  pattern: { label: 'Pattern', badgeClass: 'bg-accent-soft text-accent' },
  warning: { label: 'Warning', badgeClass: 'bg-warning-soft text-warning' },
  experiment: { label: 'Experiment', badgeClass: 'bg-surface-active text-fg' },
};

interface ReportViewerProps {
  entry: StoredStudyReport;
  onOpenChat: () => void;
}

export function ReportViewer({ entry, onOpenChat }: ReportViewerProps) {
  const { report, analytics, resolvedModel, rangeLabel, createdAt } = entry;
  const generatedDate = new Date(createdAt);
  const generatedLabel = Number.isNaN(generatedDate.getTime())
    ? createdAt
    : formatDate(generatedDate);

  const kpis = [
    { label: 'Focus time', value: formatMinutes(analytics.totals.focusMinutes) },
    { label: 'Sessions', value: String(analytics.totals.sessionCount) },
    {
      label: 'Follow-through',
      value:
        analytics.totals.followThroughPct === null ? '—' : `${analytics.totals.followThroughPct}%`,
    },
    { label: 'Active days', value: String(analytics.totals.activeDays) },
  ];

  return (
    <article className="mx-auto w-full max-w-3xl space-y-6 p-5 sm:p-6">
      <header className="space-y-3 border-b border-border pb-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span className="rounded-full bg-surface-active px-2 py-0.5 font-medium text-fg">
            {rangeLabel}
          </span>
          <span>Generated {generatedLabel}</span>
          <span>Model: {resolvedModel.label}</span>
        </div>
        <h3 className="text-xl leading-snug font-semibold text-fg text-balance">{report.title}</h3>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="rounded-lg border border-border bg-surface px-3 py-2.5">
              <dt className="text-[11px] text-fg-muted">{kpi.label}</dt>
              <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">{kpi.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {report.dataSufficiency !== 'sufficient' && report.dataNotice && (
        <aside
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-fg"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <span className="font-semibold capitalize">{report.dataSufficiency} data: </span>
            {report.dataNotice}
          </div>
        </aside>
      )}

      <section
        aria-labelledby="report-profile-heading"
        className="rounded-xl border border-border bg-surface-sidebar p-5"
      >
        <p
          id="report-profile-heading"
          className="text-[11px] font-semibold tracking-wider text-fg-muted uppercase"
        >
          Profile overview
        </p>
        <div className="mt-2 space-y-2.5 text-[15px] leading-relaxed text-fg text-pretty">
          {report.profileOverview
            .split(/\r?\n\s*\r?\n/)
            .map((part) => part.trim())
            .filter(Boolean)
            .map((paragraph, index) => (
              <p key={index} className="whitespace-pre-line">
                {paragraph}
              </p>
            ))}
        </div>
      </section>

      {report.comparisonToPrevious && (
        <section
          aria-labelledby="report-comparison-heading"
          className="space-y-3 rounded-xl border border-border bg-surface-raised p-4 shadow-xs"
        >
          <h3 id="report-comparison-heading" className="text-sm font-semibold text-fg">
            Since last report
          </h3>
          <p className="text-sm leading-relaxed text-fg">{report.comparisonToPrevious.summary}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <DeltaColumn
              title="Improved"
              items={report.comparisonToPrevious.improved}
              toneClass="text-studied"
            />
            <DeltaColumn
              title="Worsening"
              items={report.comparisonToPrevious.worsening}
              toneClass="text-danger"
            />
            <DeltaColumn
              title="Steady"
              items={report.comparisonToPrevious.steady}
              toneClass="text-accent"
            />
          </div>
        </section>
      )}

      <ReportCharts charts={report.charts} />

      {report.highlights.length > 0 && (
        <section aria-labelledby="report-highlights-heading" className="space-y-3">
          <h3 id="report-highlights-heading" className="text-sm font-semibold text-fg">
            Insights &amp; next moves
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {report.highlights.map((highlight, index) => (
              <HighlightCard key={`${highlight.title}-${index}`} highlight={highlight} />
            ))}
          </div>
        </section>
      )}

      <figure className="rounded-r-xl border-l-3 border-accent bg-surface-sidebar px-5 py-4">
        <p className="text-xs font-semibold text-accent">{report.closingQuote.leadIn}</p>
        <blockquote className="mt-1.5 text-base leading-relaxed font-medium text-fg italic text-pretty">
          “{report.closingQuote.quote}”
        </blockquote>
        <figcaption className="mt-2 text-xs text-fg-muted">
          — {report.closingQuote.author}
        </figcaption>
      </figure>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-fg">Want to dig deeper?</p>
          <p className="text-xs text-fg-muted">
            Ask follow-up questions about these numbers or plan your next week together.
          </p>
        </div>
        <Button variant="primary" onClick={onOpenChat}>
          <MessageSquareText aria-hidden className="size-4" />
          Talk about your results
        </Button>
      </div>
    </article>
  );
}

function DeltaColumn({
  title,
  items,
  toneClass,
}: {
  title: string;
  items: readonly string[];
  toneClass: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-lg bg-surface p-3">
      <h4 className={cn('text-xs font-semibold', toneClass)}>{title}</h4>
      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-fg-muted">
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function HighlightCard({ highlight }: { highlight: ReportHighlight }) {
  const meta = CATEGORY_META[highlight.category];
  return (
    <article className="flex flex-col gap-2 rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
      <span
        className={cn(
          'self-start rounded-full px-2 py-0.5 text-[11px] font-semibold',
          meta.badgeClass,
        )}
      >
        {meta.label}
      </span>
      <h4 className="text-sm font-semibold text-fg text-balance">{highlight.title}</h4>
      <p className="text-xs font-medium text-fg-muted">{highlight.evidence}</p>
      <p className="text-xs leading-relaxed text-fg">{highlight.detail}</p>
      <p className="mt-auto border-t border-border pt-2 text-xs text-fg">
        <span className="font-semibold text-fg-muted">Next step: </span>
        {highlight.action}
      </p>
    </article>
  );
}
