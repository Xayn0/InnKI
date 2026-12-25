/**
 * The study timer as a value that moves forward in time. Pure functions; `state/studyClock` calls
 * `advance` every second and stores the result.
 */
import type { StudyPlanId } from '@/services/persistence';
import { breakSeconds, getPlan } from './plans';

export interface Timer {
  sessionId: string;
  plan: StudyPlanId;
  phase: 'focus' | 'break';
  /** Which stretch of work this is, or which one the break follows. Counts from 1. */
  round: number;
  /** Seconds since the phase began, without the pauses. */
  elapsed: number;
  isRunning: boolean;
  /** In milliseconds, like Date.now(). Up to here, everything is counted. */
  countedUntil: number;
}

export interface Step {
  timer: Timer;
  /** Work that was done during this step. */
  studiedSeconds: number;
  /** The phase that has just begun, if one has. */
  begun: Timer['phase'] | null;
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

/** Null for a phase without an end. */
export function phaseSeconds({ plan, phase, round }: Timer): number | null {
  const { focusMinutes, ...rest } = getPlan(plan);
  if (phase === 'break') return breakSeconds({ focusMinutes, ...rest }, round);
  return focusMinutes === null ? null : focusMinutes * 60;
}

/** What the timer shows: what is left of the phase, or how long it has lasted if it has no end. */
export function shownSeconds(timer: Timer): number {
  const total = phaseSeconds(timer);
  return Math.floor(total === null ? timer.elapsed : Math.max(0, Math.ceil(total - timer.elapsed)));
}

export function advance(timer: Timer, now: number): Step {
  const still = { timer, studiedSeconds: 0, begun: null, wasInterrupted: false };
  // The clock of the device can also be set back.
  if (!timer.isRunning || now <= timer.countedUntil) return still;
  if (now - timer.countedUntil > MAX_GAP_MS) {
    return { ...still, timer: { ...timer, isRunning: false }, wasInterrupted: true };
  }

  let rest = (now - timer.countedUntil) / 1000;
  let current: Timer = { ...timer, countedUntil: now };
  let studiedSeconds = 0;
  let begun: Step['begun'] = null;
  while (rest > 0) {
    const total = phaseSeconds(current);
    const spent = total === null ? rest : Math.min(rest, Math.max(0, total - current.elapsed));
    if (current.phase === 'focus') studiedSeconds += spent;
    current = { ...current, elapsed: current.elapsed + spent };
    rest -= spent;
    if (total === null || current.elapsed < total) break;
    current = nextPhase(current);
    begun = current.phase;
  }
  return { timer: current, studiedSeconds, begun, wasInterrupted: false };
}

export function nextPhase(timer: Timer): Timer {
  return timer.phase === 'focus'
    ? { ...timer, phase: 'break', elapsed: 0 }
    : { ...timer, phase: 'focus', round: timer.round + 1, elapsed: 0 };
}

export function setRunning(timer: Timer, isRunning: boolean, now: number): Timer {
  return { ...timer, isRunning, countedUntil: now };
}

/** Reads a stored timer. Null if it is none, for example from another version of the app. */
export function parseTimer(text: string | null): Timer | null {
  if (text === null) return null;
  try {
    const timer = JSON.parse(text) as Timer | null;
    if (!timer || typeof timer.sessionId !== 'string') return null;
    if (![timer.round, timer.elapsed, timer.countedUntil].every(Number.isFinite)) return null;
    getPlan(timer.plan);
    return timer;
  } catch {
    return null;
  }
}
