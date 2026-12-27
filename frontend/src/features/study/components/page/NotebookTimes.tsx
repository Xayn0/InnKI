import { useMemo } from 'react';
import type { StudySession } from '@/services/persistence';
import { formatMinutes } from '../../model/days';
import { rangeDays, timeByNotebook, type StatsRange } from '../../model/insights';
import { useNotebookStore } from '../../state/notebookStore';

const MAX_SHOWN = 6;

interface NotebookTimesProps {
  sessions: readonly StudySession[];
  range: StatsRange;
  now: Date;
}

export function NotebookTimes({ sessions, range, now }: NotebookTimesProps) {
  const notebooks = useNotebookStore((s) => s.notebooks);
  const days = rangeDays(range);
  const allTimes = useMemo(
    () => timeByNotebook(sessions, notebooks, now, days),
    [sessions, notebooks, now, days],
  );
  const times = useMemo(() => {
    const shown = allTimes.slice(0, MAX_SHOWN);
    const rest = allTimes.slice(MAX_SHOWN);
    if (rest.length === 0) return shown;
    const otherSeconds = rest.reduce((sum, entry) => sum + entry.seconds, 0);
    return [
      ...shown,
      {
        notebookId: '__other__',
        name: `Other (${rest.length} ${rest.length === 1 ? 'notebook' : 'notebooks'})`,
        seconds: otherSeconds,
      },
    ];
  }, [allTimes]);
  const totalSeconds = allTimes.reduce((sum, entry) => sum + entry.seconds, 0);
  const most = Math.max(1, ...times.map((entry) => entry.seconds));

  return (
    <section
      aria-labelledby="notebook-times"
      className="flex flex-col rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <h2 id="notebook-times" className="text-sm font-semibold">
        Where your time went
      </h2>
      {times.length === 0 ? (
        <p className="mt-4 rounded-lg bg-surface-hover px-3 py-4 text-center text-xs text-pretty text-fg-muted">
          Start a timer to see how your focus time splits across notebooks.
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-xs text-fg-muted">
            {days === null ? 'All recorded focus time' : `The last ${days} days`}
          </p>
          <ul className="mt-4 space-y-3">
            {times.map(({ notebookId, name, seconds }) => {
              const share = totalSeconds > 0 ? Math.round((seconds / totalSeconds) * 100) : 0;
              return (
                <li key={notebookId ?? 'none'}>
                  <span className="flex items-baseline gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                      {formatMinutes(seconds / 60)} · {share}%
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className="mt-1.5 block h-2 overflow-hidden rounded-full bg-surface-active"
                  >
                    <span
                      style={{ width: `max(6px, ${(seconds / most) * 100}%)` }}
                      className="block h-full rounded-full bg-accent"
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
