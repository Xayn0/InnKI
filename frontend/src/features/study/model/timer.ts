import type { StudyBreakKind, StudyPlanId } from '@/services/persistence';
import { breakSeconds as planBreakSeconds, getPlan } from './plans';

export const DEFAULT_BREAK_SECONDS = 5 * 60;

export interface Timer {
  sessionId: string | null;
  plan: StudyPlanId;
  phase: 'focus' | 'break';

  round: number;

  elapsed: number;
  isRunning: boolean;

  countedUntil: number;

  breakKind?: StudyBreakKind;

  breakTargetSeconds?: number | null;

  resumeFocusElapsed?: number | null;

  breakId?: string | null;

  beepedHalves?: number;
}

export interface Step {
  timer: Timer;

  studiedSeconds: number;

  breakSeconds: number;

  focusFinished: boolean;

  breakBeep: 'half' | 'target' | null;

  breakTargetReached: boolean;

  wasInterrupted: boolean;
}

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

export function isBreakWaiting(timer: Timer): boolean {
  return timer.phase === 'break' && !timer.isRunning && !timer.breakId && timer.elapsed === 0;
}

export function phaseSeconds({ plan, phase }: Timer): number | null {
  if (phase === 'break') return null;
  const { focusMinutes } = getPlan(plan);
  return focusMinutes === null ? null : focusMinutes * 60;
}

export function breakTargetOf(timer: Timer): number {
  return (
    timer.breakTargetSeconds ??
    (planBreakSeconds(getPlan(timer.plan), timer.round) || DEFAULT_BREAK_SECONDS)
  );
}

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
