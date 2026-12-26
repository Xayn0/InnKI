/** What users do with a running or waiting study/break timer. */
import type { StudyBreak, StudyBreakKind } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { prepareBell } from '../lib/bell';
import { formatQuoteLine, nextQuote } from '../lib/nextQuote';
import { formatMinutes } from '../model/days';
import { isBooked, isMostlyStudied } from '../model/sessions';
import {
  DEFAULT_BREAK_SECONDS,
  finishBreak,
  isBreakWaiting,
  nextPhase,
  setBreakTarget,
  setRunning,
  startMidSessionBreak,
  startReadyBreak,
  startStandaloneBreak,
  type Timer,
} from '../model/timer';
import { useNotebookStore } from './notebookStore';
import { SESSION_TOAST } from './startTimers';
import { saveStudyTime, tick } from './studyClock';
import { openStudyDialog } from './studyDialogStore';
import { findBreak, findSession, useStudyStore } from './studyStore';
import { getTimer, setTimer } from './timerStore';

/** A timer that was started by mistake leaves no session behind. */
const MIN_SECONDS = 60;
/** Accidental taps under 5 seconds are dropped from break stats. */
const MIN_BREAK_SECONDS = 5;

export function pauseTimer(): void {
  change((timer) => setRunning(timer, false, Date.now()));
}

export function resumeTimer(): void {
  prepareBell();
  change((timer) => setRunning(timer, true, Date.now()));
}

/** Moves to a waiting break (or next waiting focus round) without auto-starting it. */
export function skipPhase(): void {
  change((timer) => nextPhase(timer));
}

/** Starts counting up a break: standalone, mid-session (pausing focus), or planned (after focus). */
export async function startBreakNow(targetSeconds = DEFAULT_BREAK_SECONDS): Promise<void> {
  prepareBell();
  tick();
  const now = Date.now();
  const current = getTimer();
  const { currentId } = useNotebookStore.getState();

  let kind: StudyBreakKind = 'standalone';
  let sessionId: string | null = null;
  let notebookId: string | null = currentId;
  let plannedTarget = targetSeconds;

  if (current) {
    if (current.phase === 'break' && !isBreakWaiting(current)) return;
    sessionId = current.sessionId;
    const session = sessionId ? findSession(sessionId) : undefined;
    if (session) notebookId = session.notebookId;
    if (current.phase === 'focus') {
      kind = 'mid-session';
    } else {
      kind = current.breakKind ?? 'planned';
      plannedTarget = current.breakTargetSeconds ?? targetSeconds;
    }
  }

  const studyBreak: StudyBreak = {
    id: crypto.randomUUID(),
    sessionId,
    notebookId,
    kind,
    startsAt: new Date(now).toISOString(),
    targetSeconds: plannedTarget,
    durationSeconds: 0,
  };

  let next: Timer;
  if (!current) {
    next = startStandaloneBreak(now, studyBreak.id, plannedTarget);
  } else if (current.phase === 'focus') {
    next = startMidSessionBreak(current, now, studyBreak.id);
    studyBreak.targetSeconds = next.breakTargetSeconds ?? plannedTarget;
  } else {
    next = startReadyBreak(current, now, studyBreak.id);
    studyBreak.targetSeconds = next.breakTargetSeconds ?? plannedTarget;
  }

  setTimer(next);
  const added = await useStudyStore.getState().addBreak(studyBreak);
  if (!added && getTimer()?.breakId === studyBreak.id) {
    setTimer(current ?? null);
  }
}

/**
 * Stops the active break and persists (or drops <5s accidental taps). Never starts studying unless
 * `startFocus` is explicitly true (from clicking "Continue studying" / "Start round N").
 */
export async function endBreak({ startFocus }: { startFocus: boolean }): Promise<void> {
  if (startFocus) prepareBell();
  tick();
  const timer = getTimer();
  if (!timer || timer.phase !== 'break') return;
  const breakId = timer.breakId;
  const next = finishBreak(timer, Date.now(), { startFocus });
  setTimer(next);
  await settleBreak(breakId);
}

/** Dismisses a waiting break prompt when no session is attached. */
export function dismissReadyBreak(): void {
  const timer = getTimer();
  if (timer && isBreakWaiting(timer) && timer.sessionId === null) setTimer(null);
}

/** Updates the target duration of the active or waiting break (re-baselines half-break beeps). */
export function changeBreakTarget(seconds: number): void {
  tick();
  const timer = getTimer();
  if (!timer || timer.phase !== 'break') return;
  setTimer(setBreakTarget(timer, seconds));
  if (timer.breakId) {
    void useStudyStore.getState().updateBreakTarget(timer.breakId, seconds);
  }
}

function change(update: (timer: Timer) => Timer): void {
  // Counts up to this moment first.
  tick();
  const timer = getTimer();
  if (timer) setTimer(update(timer));
}

async function settleBreak(breakId: string | null | undefined): Promise<void> {
  if (!breakId) return;
  const studyBreak = findBreak(breakId);
  if (!studyBreak) return;
  if (studyBreak.durationSeconds < MIN_BREAK_SECONDS) {
    await useStudyStore.getState().removeBreak(breakId);
    return;
  }
  saveStudyTime();
}

/** Ends the session of the timer, commits any active break, and says something about it. */
export async function finishTimer(): Promise<void> {
  tick();
  const timer = getTimer();
  setTimer(null);
  if (timer?.breakId) await settleBreak(timer.breakId);
  const session = timer?.sessionId ? findSession(timer.sessionId) : undefined;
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
