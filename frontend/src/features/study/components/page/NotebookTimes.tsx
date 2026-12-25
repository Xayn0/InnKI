/** Where the time of the last weeks went, by notebook. */
import { useMemo } from 'react';
import type { StudySession } from '@/services/persistence';
import { formatMinutes } from '../../model/days';
import { RECENT_DAYS, timeByNotebook } from '../../model/insights';
import { useNotebookStore } from '../../state/notebookStore';

const MAX_SHOWN = 6;

export function NotebookTimes({ sessions, now }: { sessions: StudySession[]; now: Date }) {
  const notebooks = useNotebookStore((s) => s.notebooks);
  const times = useMemo(
    () => timeByNotebook(sessions, notebooks, now).slice(0, MAX_SHOWN),
    [sessions, notebooks, now],
  );
  const most = times[0]?.seconds ?? 1;

  return (
    <section aria-labelledby="notebook-times">
      <h2 id="notebook-times" className="text-sm font-semibold">
        Where your time went
      </h2>
      {times.length === 0 ? (
        <p className="mt-2 text-pretty text-fg-muted">
          Start a timer or keep a booked session, and the hours of each notebook appear here.
        </p>
      ) : (
        <>
          <p className="mt-1 text-fg-muted">The last {RECENT_DAYS} days</p>
          <ul className="mt-3 space-y-2.5">
            {times.map(({ notebookId, name, seconds }) => (
              <li key={notebookId ?? 'none'}>
                <span className="flex gap-3">
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                    {formatMinutes(seconds / 60)}
                  </span>
                </span>
                <span
                  aria-hidden
                  style={{ width: `max(4px, ${(seconds / most) * 100}%)` }}
                  className="mt-1 block h-1.5 rounded-r-full bg-accent"
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
