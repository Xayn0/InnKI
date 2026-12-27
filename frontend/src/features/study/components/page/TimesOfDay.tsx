import { useMemo } from 'react';
import type { StudySession } from '@/services/persistence';
import {
  findPattern,
  followThrough,
  rangeDays,
  type Pattern,
  type StatsRange,
} from '../../model/insights';
import { statusOf } from '../../model/sessions';
import { StatusMark } from '../StatusMark';

const MAX_BOXES = 14;

interface TimesOfDayProps {
  sessions: readonly StudySession[];
  range?: StatsRange;
  now: Date;
}

export function TimesOfDay({ sessions, range = '30d', now }: TimesOfDayProps) {
  const days = rangeDays(range);
  const records = useMemo(() => followThrough(sessions, now, days), [sessions, now, days]);
  const pattern = findPattern(records);
  const used = records.filter((record) => record.sessions.length > 0);

  return (
    <section
      aria-labelledby="times-of-day"
      className="rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <h2 id="times-of-day" className="text-sm font-semibold">
        When you show up
      </h2>
      {used.length === 0 ? (
        <p className="mt-4 rounded-lg bg-surface-hover px-3 py-4 text-center text-xs text-pretty text-fg-muted">
          After a few booked sessions, this shows which time of the day works best for you.
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-xs text-pretty text-fg-muted">
            {pattern
              ? describe(pattern)
              : days === null
                ? 'All booked sessions.'
                : `Your booked sessions of the last ${days} days.`}
          </p>
          <ul className="mt-4 space-y-2.5">
            {used.map((record) => (
              <li key={record.part} className="flex items-center gap-3 text-sm">
                <span title={`${record.hours} o’clock`} className="w-19 shrink-0 font-medium">
                  {record.label}
                </span>
                <span aria-hidden className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                  {record.sessions.length > MAX_BOXES && (
                    <span className="rounded-sm bg-surface-active px-1.5 py-0.5 text-[10px] font-medium text-fg-muted tabular-nums">
                      +{record.sessions.length - MAX_BOXES} earlier
                    </span>
                  )}
                  {record.sessions.slice(-MAX_BOXES).map((session) => (
                    <StatusMark key={session.id} status={statusOf(session, now.getTime())} />
                  ))}
                </span>
                <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                  {record.kept} of {record.sessions.length}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function describe({ best, worst }: Pattern): string {
  const of = (record: Pattern['best']) => `${record.kept} of ${record.sessions.length}`;
  return (
    `You kept ${of(best)} sessions in the ${best.label.toLowerCase()}, but only ${of(worst)} ` +
    `${worst.part === 'night' ? 'at night' : `in the ${worst.label.toLowerCase()}`}. ` +
    `Book the important things for the ${best.label.toLowerCase()}.`
  );
}
