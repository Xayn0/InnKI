import { CircleAlert } from 'lucide-react';
import { Button } from '@/shared/ui';
import type { Failure } from '../../api/AssistantError';
import type { RunErrorCode } from '../../protocol';
import { openAssistantSettings } from '../../state/settingsDialogStore';

interface FailureNoticeProps {
  failure: Failure;
  onRetry?: () => void;
}

/** Checked when written down, but a newer server may send codes that this version does not know. */
function codes(...known: Array<RunErrorCode | 'invalid_token'>): ReadonlySet<string> {
  return new Set(known);
}

/** Failures that the user can get around with an AI account of their own. */
const SOLVED_BY_OWN_ACCOUNT = codes(
  'rate_limited',
  'no_credit',
  'bad_key',
  'no_model',
  'plan_limit',
);
/** Asking the same question again would end the same way. */
const NOT_WORTH_RETRYING = codes('declined', 'invalid_token', 'bad_key', 'no_model', 'plan_limit');

/** What went wrong, and the most useful next step. */
export function FailureNotice({ failure, onRetry }: FailureNoticeProps) {
  const canRetry = onRetry && !NOT_WORTH_RETRYING.has(failure.code);
  const needsAccount = SOLVED_BY_OWN_ACCOUNT.has(failure.code);
  return (
    <div role="alert" className="rounded-lg bg-danger-soft p-2.5 text-sm">
      <p className="flex items-start gap-2 text-pretty">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
        {failure.message}
      </p>
      {(canRetry || needsAccount) && (
        <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
          {canRetry && (
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          )}
          {needsAccount && (
            <Button
              size="sm"
              variant={canRetry ? 'ghost' : 'secondary'}
              onClick={openAssistantSettings}
            >
              {failure.code === 'bad_key' ? 'Reconnect your account' : 'Use your own account'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
