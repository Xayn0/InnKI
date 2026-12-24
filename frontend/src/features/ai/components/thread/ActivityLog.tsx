import { Check, ChevronRight, CircleAlert } from 'lucide-react';
import { Spinner } from '@/shared/ui';
import { MISSING_NOTES_ACTIVITY, OWN_KEY_ACTIVITY } from '../../protocol';
import type { Activity } from '../../state/thread';

interface ActivityLogProps {
  activities: readonly Activity[];
  isRunning: boolean;
}

/** What the user has to know stays in view when the other rows are folded. */
const NOTICES: ReadonlySet<string> = new Set([OWN_KEY_ACTIVITY, MISSING_NOTES_ACTIVITY]);

/** What the assistant is doing, step by step. Folds into one line when the run is over. */
export function ActivityLog({ activities, isRunning }: ActivityLogProps) {
  if (isRunning) {
    const isBetweenSteps = activities.every((activity) => activity.status !== 'running');
    return (
      <ul className="flex flex-col gap-1">
        {activities.map((activity) => (
          <ActivityRow key={activity.id} activity={activity} />
        ))}
        {isBetweenSteps && (
          <ActivityRow
            activity={{
              id: 'waiting',
              status: 'running',
              label: activities.length === 0 ? 'Reading your canvas' : 'Thinking',
            }}
          />
        )}
      </ul>
    );
  }

  const notices = activities.filter(({ id }) => NOTICES.has(id));
  const steps = activities.filter(({ id }) => !NOTICES.has(id));
  return (
    <>
      {notices.length > 0 && (
        <ul className="flex flex-col gap-1">
          {notices.map((notice) => (
            <ActivityRow key={notice.id} activity={notice} />
          ))}
        </ul>
      )}
      {steps.length > 0 && (
        <details className="group text-fg-muted">
          <summary className="pressable flex w-fit cursor-pointer list-none items-center gap-1 rounded-md hover:text-fg pointer-coarse:-my-2.5 pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden
              className="size-3.5 transition-transform duration-150 group-open:rotate-90"
            />
            {steps.length === 1 ? '1 step' : `${steps.length} steps`}
          </summary>
          <ul className="mt-1 flex flex-col gap-1">
            {steps.map((activity) => (
              <ActivityRow key={activity.id} activity={activity} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ActivityRow({ activity: { status, label, detail } }: { activity: Activity }) {
  return (
    <li className="flex list-none items-start gap-2 leading-5 text-fg-muted [&_svg]:mt-0.75 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {status === 'running' && <Spinner />}
      {status === 'done' && <Check aria-hidden className="text-success" />}
      {status === 'error' && <CircleAlert aria-label="Problem" className="text-warning" />}
      <span className="min-w-0">
        {label}
        {detail && <span className="block truncate text-xs">{detail}</span>}
      </span>
    </li>
  );
}
