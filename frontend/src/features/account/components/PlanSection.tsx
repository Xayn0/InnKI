import type { AuthUser } from '@/features/auth';
import { Button, SettingsRow } from '@/shared/ui';
import type { AccountUsage } from '../api/accountApi';
import { useUsage } from '../hooks/useUsage';
import { formatRenewal, formatSize } from '../lib/formatUsage';
import { UsageMeter } from './UsageMeter';
import { WaitlistSection } from './WaitlistSection';

const PRO_PLAN = 'pro';

/** The plan, with this month's answers of the assistant and the space that files take up. */
export function PlanSection({ user }: { user: AuthUser }) {
  const { state, reload } = useUsage();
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
      return (
        <>
          <Plan usage={state.usage} />
          {state.usage.plan.id !== PRO_PLAN && <WaitlistSection user={user} />}
        </>
      );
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
