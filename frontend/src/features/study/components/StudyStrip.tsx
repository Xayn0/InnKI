import type { ReactNode } from 'react';
import { Button } from '@/shared/ui';
import { useNow } from '../hooks/useNow';
import { formatDay, formatMinutes, formatTime } from '../model/days';
import {
  currentSession,
  nextSession,
  sessionToReview,
  startableSession,
  type BookedSession,
} from '../model/sessions';
import { startSession } from '../state/startTimers';
import { openStudyDialog } from '../state/studyDialogStore';
import { useStudyStore } from '../state/studyStore';
import { useTimerStore } from '../state/timerStore';

export function StudyStrip({ actionableOnly = false }: { actionableOnly?: boolean } = {}) {
  const now = useNow();
  const sessions = useStudyStore((s) => s.sessions);
  const timedId = useTimerStore((s) => s.timer?.sessionId);
  const time = now.getTime();

  const startable = startableSession(sessions, time);
  if (startable) {
    const isOn = currentSession(sessions, time) !== null;
    return (
      <Line
        session={startable}
        lead={isOn ? 'Now' : 'Starts soon'}
        detail={`${formatMinutes(startable.plannedMinutes)} from ${formatTime(startable.startsAt)}`}
      >
        {timedId !== startable.id && (
          <Button variant="primary" size="sm" onClick={() => startSession(startable)}>
            Start
          </Button>
        )}
      </Line>
    );
  }

  const toReview = sessionToReview(sessions, time);
  if (toReview) {
    return (
      <Line
        session={toReview}
        lead="How did it go?"
        detail={formatDay(new Date(toReview.startsAt), now)}
      >
        <Button
          size="sm"
          onClick={() => openStudyDialog({ type: 'review', sessionId: toReview.id })}
        >
          Look back
        </Button>
      </Line>
    );
  }

  if (actionableOnly) return null;

  const next = nextSession(sessions, time);
  if (!next) return null;
  const start = new Date(next.startsAt);
  return (
    <Line
      session={next}
      lead="Next"
      detail={`${formatDay(start, now)} at ${formatTime(start)}, ${formatMinutes(next.plannedMinutes)}`}
    />
  );
}

interface LineProps {
  session: BookedSession;
  lead: string;
  detail: string;
  children?: ReactNode;
}

function Line({ session, lead, detail, children }: LineProps) {
  return (
    <div className="flex min-h-11 items-center gap-3 rounded-lg bg-surface-hover py-1.5 pr-2 pl-3.5">
      <button
        type="button"
        onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
        className="pressable flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-left pointer-coarse:py-2"
      >
        <span className="text-fg-muted">{lead}</span>
        <span className="min-w-0 truncate font-medium">{session.title}</span>
        <span className="text-xs text-fg-muted">{detail}</span>
      </button>
      {children}
    </div>
  );
}
