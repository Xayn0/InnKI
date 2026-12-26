import type { AuthUser } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { Button, SettingsRow } from '@/shared/ui';
import type { AccountUsage } from '../api/accountApi';
import { useUsage } from '../hooks/useUsage';
import { formatRenewal, formatSize } from '../lib/formatUsage';
import { WaitlistSection } from './WaitlistSection';

const PRO_PLAN = 'pro';

export function PlanSection({ user }: { user: AuthUser }) {
  const usage = useUsage();
  const hasPro = usage.state.status === 'ready' && usage.state.usage.plan.id === PRO_PLAN;
  return (
    <>
      <PlanState {...usage} />
      <WaitlistSection user={user} hasPro={hasPro} />
    </>
  );
}

function PlanState({ state, reload }: ReturnType<typeof useUsage>) {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label="Loading your plan…" className="flex flex-col gap-3 py-3">
          <div className="h-5 w-24 rounded-sm bg-surface-active" />
          <div className="h-7 rounded-sm bg-surface-active" />
          <div className="h-7 rounded-sm bg-surface-active" />
        </div>
      );
    case 'failed':
      return (
        <SettingsRow title="Your plan could not be loaded" description={state.message}>
          <Button onClick={reload}>Try again</Button>
        </SettingsRow>
      );
    case 'ready':
      return <Plan usage={state.usage} />;
  }
}

function Plan({ usage: { plan, period, aiRuns, storage } }: { usage: AccountUsage }) {
  return (
    <div className="py-3">
      <h3 className="font-medium">{plan.name} plan</h3>
      <div className="mt-2 flex flex-col gap-3">
        <UsageMeter
          label="AI answers this month"
          used={aiRuns.used}
          limit={aiRuns.limit}
          format={(amount) => amount.toLocaleString('en')}
        />
        <UsageMeter
          label="PDFs and pictures"
          used={storage.usedBytes}
          limit={storage.limitBytes}
          format={formatSize}
        />
      </div>
      {aiRuns.limit !== null && (
        <p className="mt-3 text-pretty text-fg-muted">
          The count of answers starts again on {formatRenewal(period.end)}. Answers through an AI
          account of your own do not count.
        </p>
      )}
    </div>
  );
}

function UsageMeter({
  label,
  used,
  limit,
  format,
}: {
  label: string;
  used: number;
  limit: number | null;
  format: (amount: number) => string;
}) {
  const isUsedUp = limit !== null && used >= limit;
  const summary =
    limit === null ? `${format(used)}, no limit` : `${format(used)} of ${format(limit)}`;
  return (
    <div>
      <div className="flex justify-between gap-4">
        <span>{label}</span>
        <span
          className={cn('tabular-nums', isUsedUp ? 'font-medium text-danger' : 'text-fg-muted')}
        >
          {summary}
        </span>
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={summary}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-active"
        >
          <div
            className={cn('h-full rounded-full', isUsedUp ? 'bg-danger' : 'bg-accent')}
            style={{ width: `${isUsedUp ? 100 : (used / limit) * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
