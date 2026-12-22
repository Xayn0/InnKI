import { Check, ChevronRight, CircleAlert } from 'lucide-react';
import { Spinner } from '@/shared/ui';
import type { Activity } from '../../state/thread';

interface ActivityLogProps {
  activities: readonly Activity[];
  isRunning: boolean;
}

/** The backend reports under this id that the user's own key did not work. */
const OWN_KEY_ACTIVITY = 'own-key';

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
              label: activities.length === 0 ? 'Looking at your canvas' : 'Thinking',
            }}
          />
        )}
      </ul>
    );
  }

  const notice = activities.find((activity) => activity.id === OWN_KEY_ACTIVITY);
  const steps = activities.filter((activity) => activity !== notice);
  return (
    <>
      {notice && (
        <ul>
          <ActivityRow activity={notice} />
        </ul>
      )}
      {steps.length > 0 && (
        <details className="group text-fg-muted">
          <summary className="pressable flex w-fit cursor-pointer list-none items-center gap-1 rounded-md hover:text-fg pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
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
      {status === 'running' && <Spinner className="text-ai" />}
      {status === 'done' && <Check aria-hidden className="text-success" />}
      {status === 'error' && <CircleAlert aria-label="Problem" className="text-warning" />}
      <span className="min-w-0">
        {label}
        {detail && <span className="block truncate text-xs">{detail}</span>}
      </span>
    </li>
  );
}
