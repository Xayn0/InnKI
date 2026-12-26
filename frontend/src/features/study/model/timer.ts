/**
 * The study timer as a value that moves forward in time. Pure functions; `state/studyClock` calls
 * `advance` every second and stores the result.
 *
 * Strict click-to-start rule: focus rounds never auto-start breaks, and breaks always count UP and
 * never auto-start the next focus round.
 */
import type { StudyBreakKind, StudyPlanId } from '@/services/persistence';
import { breakSeconds as planBreakSeconds, getPlan } from './plans';

/** Used when no plan-specific break duration applies (e.g. freestyle or standalone breaks). */
export const DEFAULT_BREAK_SECONDS = 5 * 60;

export interface Timer {
  /** Null for a standalone break or a waiting break after a booked session ended. */
  sessionId: string | null;
  plan: StudyPlanId;
  phase: 'focus' | 'break';
  /** Which stretch of work this is, or which one the break follows. Counts from 1. */
  round: number;
  /** Seconds since the phase began, without pauses. Breaks always count upward from 0. */
  elapsed: number;
  isRunning: boolean;
  /** In milliseconds, like Date.now(). Up to here, everything is counted. */
  countedUntil: number;
  /** Set while waiting for or taking a break. */
  breakKind?: StudyBreakKind;
  /** Target break length in seconds; beeps fire at every half of this interval. */
  breakTargetSeconds?: number | null;
  /** Saved focus elapsed seconds when a user pauses mid-session to take a break. */
  resumeFocusElapsed?: number | null;
  /** Persisted StudyBreak row id while the break is active. */
  breakId?: string | null;
  /** Number of half-break intervals already beeped during the current break. */
  beepedHalves?: number;
}

export interface Step {
  timer: Timer;
  /** Work that was done during this step. */
  studiedSeconds: number;
  /** Break time counted upward during this step. */
  breakSeconds: number;
  /** True when a timed focus block just finished and is waiting for the user to start the break. */
  focusFinished: boolean;
  /** 'half' at odd half-break intervals (e.g. 2:30, 7:30...), 'target' at full multiples (5:00, 10:00...). */
  breakBeep: 'half' | 'target' | null;
  /** True the first time a break reaches its planned target length. */
  breakTargetReached: boolean;
  /** True when the page was asleep or closed for so long that the timer was paused instead. */
  wasInterrupted: boolean;
}

/**
 * Pages in the background tick once a minute. A longer gap means that the page was closed or the device
 * asleep, and nobody knows whether the user went on studying.
 */
export const MAX_GAP_MS = 5 * 60 * 1000;

export function startTimer(sessionId: string, plan: StudyPlanId, now: number): Timer {
  return {
    sessionId,
    plan,
    phase: 'focus',
    round: 1,
    elapsed: 0,
    isRunning: true,
    countedUntil: now,
  };
}

export function startStandaloneBreak(
  now: number,
  breakId: string,
  targetSeconds = DEFAULT_BREAK_SECONDS,
): Timer {
  return {
    sessionId: null,
    plan: 'pomodoro',
    phase: 'break',
    round: 1,
    elapsed: 0,
    isRunning: true,
    countedUntil: now,
    breakKind: 'standalone',
    breakTargetSeconds: targetSeconds,
    resumeFocusElapsed: null,
    breakId,
    beepedHalves: 0,
  };
}

export function startMidSessionBreak(timer: Timer, now: number, breakId: string): Timer {
  const target = planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS;
  return {
    ...timer,
    phase: 'break',
    elapsed: 0,
    isRunning: true,
    countedUntil: now,
    breakKind: 'mid-session',
    breakTargetSeconds: target,
    resumeFocusElapsed: timer.elapsed,
    breakId,
    beepedHalves: 0,
  };
}

export function startReadyBreak(timer: Timer, now: number, breakId: string): Timer {
  return {
    ...timer,
    phase: 'break',
    elapsed: 0,
    isRunning: true,
    countedUntil: now,
    breakKind: timer.breakKind ?? 'planned',
    breakTargetSeconds:
      timer.breakTargetSeconds ??
      (planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS),
    breakId,
    beepedHalves: 0,
  };
}

/** True when focus ended (or a session finished) and the break button is waiting for a click. */
export function isBreakWaiting(timer: Timer): boolean {
  return timer.phase === 'break' && !timer.isRunning && !timer.breakId && timer.elapsed === 0;
}

/** Null for a focus phase without an end (freestyle) or a break (breaks always count up). */
export function phaseSeconds({ plan, phase }: Timer): number | null {
  if (phase === 'break') return null;
  const { focusMinutes } = getPlan(plan);
  return focusMinutes === null ? null : focusMinutes * 60;
}

/** Target break duration in seconds (always positive for breaks). */
export function breakTargetOf(timer: Timer): number {
  return (
    timer.breakTargetSeconds ??
    (planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS)
  );
}

/** What the timer shows: breaks ALWAYS count up; timed focus counts down. */
export function shownSeconds(timer: Timer): number {
  if (timer.phase === 'break') return Math.floor(timer.elapsed);
  const total = phaseSeconds(timer);
  return Math.floor(total === null ? timer.elapsed : Math.max(0, Math.ceil(total - timer.elapsed)));
}

export function advance(timer: Timer, now: number): Step {
  const still: Step = {
    timer,
    studiedSeconds: 0,
    breakSeconds: 0,
    focusFinished: false,
    breakBeep: null,
    breakTargetReached: false,
    wasInterrupted: false,
  };
  // The clock of the device can also be set back.
  if (!timer.isRunning || now <= timer.countedUntil) return still;
  if (now - timer.countedUntil > MAX_GAP_MS) {
    return { ...still, timer: { ...timer, isRunning: false }, wasInterrupted: true };
  }

  const passed = (now - timer.countedUntil) / 1000;
  if (timer.phase === 'focus') {
    const total = phaseSeconds(timer);
    const spent = total === null ? passed : Math.min(passed, Math.max(0, total - timer.elapsed));
    const nextElapsed = timer.elapsed + spent;
    if (total !== null && nextElapsed >= total) {
      const waiting: Timer = {
        ...timer,
        phase: 'break',
        elapsed: 0,
        isRunning: false,
        countedUntil: now,
        breakKind: 'planned',
        breakTargetSeconds:
          planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS,
        resumeFocusElapsed: null,
        breakId: null,
        beepedHalves: 0,
      };
      return {
        ...still,
        timer: waiting,
        studiedSeconds: spent,
        focusFinished: true,
      };
    }
    return {
      ...still,
      timer: { ...timer, elapsed: nextElapsed, countedUntil: now },
      studiedSeconds: spent,
    };
  }

  // Break phase: always counts up, never auto-starts focus, beeps every half of target.
  const nextElapsed = timer.elapsed + passed;
  const target = breakTargetOf(timer);
  const half = target / 2;
  let beepedHalves = timer.beepedHalves ?? 0;
  let breakBeep: Step['breakBeep'] = null;
  let breakTargetReached = false;
  if (half > 0) {
    const nextHalves = Math.floor(nextElapsed / half);
    if (nextHalves > beepedHalves) {
      breakTargetReached = beepedHalves < 2 && nextHalves >= 2;
      breakBeep = nextHalves % 2 === 0 ? 'target' : 'half';
      beepedHalves = nextHalves;
    }
  }
  return {
    ...still,
    timer: { ...timer, elapsed: nextElapsed, countedUntil: now, beepedHalves },
    breakSeconds: passed,
    breakBeep,
    breakTargetReached,
  };
}

/** Moves to a waiting break (or next waiting focus round) without auto-starting it. */
export function nextPhase(timer: Timer): Timer {
  if (timer.phase === 'focus') {
    return {
      ...timer,
      phase: 'break',
      elapsed: 0,
      isRunning: false,
      breakKind: 'planned',
      breakTargetSeconds:
        planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS,
      resumeFocusElapsed: null,
      breakId: null,
      beepedHalves: 0,
    };
  }
  return {
    sessionId: timer.sessionId,
    plan: timer.plan,
    phase: 'focus',
    round: timer.breakKind === 'mid-session' ? timer.round : timer.round + 1,
    elapsed: timer.breakKind === 'mid-session' ? (timer.resumeFocusElapsed ?? 0) : 0,
    isRunning: false,
    countedUntil: timer.countedUntil,
  };
}

/** Ends a break and either clears a standalone break or returns to the study session. */
export function finishBreak(
  timer: Timer,
  now: number,
  { startFocus }: { startFocus: boolean },
): Timer | null {
  if (timer.sessionId === null) return null;
  if (timer.breakKind === 'mid-session') {
    return {
      sessionId: timer.sessionId,
      plan: timer.plan,
      phase: 'focus',
      round: timer.round,
      elapsed: timer.resumeFocusElapsed ?? 0,
      isRunning: startFocus,
      countedUntil: now,
    };
  }
  return {
    sessionId: timer.sessionId,
    plan: timer.plan,
    phase: 'focus',
    round: timer.round + 1,
    elapsed: 0,
    isRunning: startFocus,
    countedUntil: now,
  };
}

/** Updates target break duration and re-baselines half-break beep count so past intervals don't burst. */
export function setBreakTarget(timer: Timer, targetSeconds: number): Timer {
  const half = targetSeconds / 2;
  return {
    ...timer,
    breakTargetSeconds: targetSeconds,
    beepedHalves: half > 0 ? Math.floor(timer.elapsed / half) : 0,
  };
}

export function setRunning(timer: Timer, isRunning: boolean, now: number): Timer {
  return { ...timer, isRunning, countedUntil: now };
}

/** Reads a stored timer (including v1.3.0 timers). Null if it is invalid. */
export function parseTimer(text: string | null): Timer | null {
  if (text === null) return null;
  try {
    const timer = JSON.parse(text) as Timer | null;
    if (!timer) return null;
    if (timer.sessionId !== null && typeof timer.sessionId !== 'string') return null;
    if (timer.sessionId === null && timer.phase !== 'break') return null;
    if (timer.phase !== 'focus' && timer.phase !== 'break') return null;
    if (![timer.round, timer.elapsed, timer.countedUntil].every(Number.isFinite)) return null;
    getPlan(timer.plan);
    return timer;
  } catch {
    return null;
  }
}
