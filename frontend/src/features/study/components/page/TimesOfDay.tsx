/** At which time of the day somebody keeps what they booked, one box per session. */
import { useMemo } from 'react';
import type { StudySession } from '@/services/persistence';
import { findPattern, followThrough, RECENT_DAYS, type Pattern } from '../../model/insights';
import { statusOf } from '../../model/sessions';
import { StatusMark } from '../StatusMark';

/** More would not fit into a row on a phone. The latest ones say the most. */
const MAX_BOXES = 14;

export function TimesOfDay({ sessions, now }: { sessions: StudySession[]; now: Date }) {
  const records = useMemo(() => followThrough(sessions, now), [sessions, now]);
  const pattern = findPattern(records);
  const used = records.filter((record) => record.sessions.length > 0);

  return (
    <section aria-labelledby="times-of-day">
      <h2 id="times-of-day" className="text-sm font-semibold">
        When you show up
      </h2>
      {used.length === 0 ? (
        <p className="mt-2 text-pretty text-fg-muted">
          After a few booked sessions, this shows which time of the day works for you.
        </p>
      ) : (
        <>
          <p className="mt-1 text-pretty text-fg-muted">
            {pattern ? describe(pattern) : `Your booked sessions of the last ${RECENT_DAYS} days.`}
          </p>
          <ul className="mt-3 space-y-2">
            {used.map((record) => (
              <li key={record.part} className="flex items-center gap-3">
                <span title={`${record.hours} o’clock`} className="w-19 shrink-0">
                  {record.label}
                </span>
                <span aria-hidden className="flex min-w-0 flex-1 flex-wrap gap-1">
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
