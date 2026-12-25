/** One box for every day of the last months: whether what was booked has also happened. */
import { useState } from 'react';
import { addDays, dayKey, formatDay, formatMinutes, startOfWeek, weekDays } from '../../model/days';
import { statusOf, type DayStatus, type DaySummary } from '../../model/sessions';
import { StatusMark } from '../StatusMark';

const WEEKS = 16;
const LEGEND: ReadonlyArray<[status: DayStatus, label: string]> = [
  ['done', 'Done'],
  ['partly', 'Partly'],
  ['missed', 'Missed'],
  ['none', 'Nothing booked'],
];

interface DayTrackerProps {
  days: ReadonlyMap<string, DaySummary>;
  now: Date;
}

export function DayTracker({ days, now }: DayTrackerProps) {
  const [shownDay, setShownDay] = useState<Date | null>(null);
  const monday = startOfWeek(now);
  const weeks = Array.from({ length: WEEKS }, (_, index) =>
    weekDays(addDays(monday, (index - WEEKS + 1) * 7)),
  );
  const described = weeks.flat().filter((day) => (days.get(dayKey(day))?.booked.length ?? 0) > 0);

  return (
    <section aria-labelledby="day-tracker">
      <h2 id="day-tracker" className="text-sm font-semibold">
        Did you show up?
      </h2>
      <div
        aria-hidden
        onPointerLeave={() => setShownDay(null)}
        className="mt-3 grid grid-flow-col grid-rows-[repeat(7,auto)] justify-between gap-y-0.5"
      >
        {weeks.flat().map((day) => {
          const key = dayKey(day);
          const isLater = key > dayKey(now);
          const status = days.get(key)?.status ?? 'none';
          return (
            <span
              key={key}
              data-day={key}
              // The gaps belong to the boxes, so that the pointer always hits one.
              onPointerEnter={() => setShownDay(day)}
              onPointerDown={() => setShownDay(day)}
              className="flex p-0.5"
            >
              {isLater && status === 'none' ? (
                <span className="size-3.5" />
              ) : (
                <StatusMark status={status} />
              )}
            </span>
          );
        })}
      </div>
      <div className="mt-2.5 flex min-h-8 flex-wrap content-start items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
        {shownDay ? (
          <p>{describeDay(shownDay, days.get(dayKey(shownDay)), now)}</p>
        ) : (
          LEGEND.map(([status, label]) => (
            <span key={status} className="flex items-center gap-1.5">
              <StatusMark status={status} className="size-3" />
              {label}
            </span>
          ))
        )}
      </div>
      {/* The same in words, for screen readers. */}
      <ul className="sr-only">
        {described.map((day) => (
          <li key={dayKey(day)}>{describeDay(day, days.get(dayKey(day)), now)}</li>
        ))}
      </ul>
    </section>
  );
}

function describeDay(day: Date, summary: DaySummary | undefined, now: Date): string {
  const date = formatDay(day, now);
  const studied = summary?.studiedSeconds ?? 0;
  const time = studied >= 60 ? `, ${formatMinutes(studied / 60)} studied` : '';
  if (!summary || summary.booked.length === 0) return `${date}: nothing booked${time}`;
  const kept = summary.booked.filter((session) => statusOf(session, now.getTime()) === 'done');
  const total = summary.booked.length;
  const sessions = total === 1 ? 'session' : 'sessions';
  return `${date}: ${kept.length} of ${total} ${sessions} done${time}`;
}
