/** What users do with a running timer. */
import { toast } from '@/shared/ui';
import { prepareBell } from '../lib/bell';
import { formatQuoteLine, nextQuote } from '../lib/nextQuote';
import { formatMinutes } from '../model/days';
import { isBooked, isMostlyStudied } from '../model/sessions';
import { nextPhase, setRunning, type Timer } from '../model/timer';
import { SESSION_TOAST } from './startTimers';
import { saveStudyTime, tick } from './studyClock';
import { openStudyDialog } from './studyDialogStore';
import { findSession, useStudyStore } from './studyStore';
import { getTimer, setTimer } from './timerStore';

/** A timer that was started by mistake leaves no session behind. */
const MIN_SECONDS = 60;

export function pauseTimer(): void {
  change((timer) => setRunning(timer, false, Date.now()));
}

export function resumeTimer(): void {
  prepareBell();
  change((timer) => setRunning(timer, true, Date.now()));
}

/** Ends the break, or goes on break early. */
export function skipPhase(): void {
  change((timer) => setRunning(nextPhase(timer), true, Date.now()));
}

function change(update: (timer: Timer) => Timer): void {
  // Counts up to this moment first.
  tick();
  const timer = getTimer();
  if (timer) setTimer(update(timer));
}

/** Ends the session of the timer, and says something about it. */
export async function finishTimer(): Promise<void> {
  tick();
  const timer = getTimer();
  setTimer(null);
  const session = timer && findSession(timer.sessionId);
  if (!session) return;
  const { update, remove } = useStudyStore.getState();

  if (isBooked(session)) {
    saveStudyTime();
    if (session.goals.length > 0) {
      openStudyDialog({ type: 'review', sessionId: session.id });
      return;
    }
    await update(session.id, { reviewedAt: new Date().toISOString() });
  } else if (session.studiedSeconds < MIN_SECONDS) {
    await remove(session.id);
    return;
  } else {
    saveStudyTime();
  }
  const isGood = !isBooked(session) || isMostlyStudied(session);
  toast.success(`${formatMinutes(session.studiedSeconds / 60)} studied`, {
    id: SESSION_TOAST,
    description: formatQuoteLine(nextQuote(isGood ? 'good' : 'bad')),
    duration: 12_000,
  });
}
