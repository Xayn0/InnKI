/**
 * Counts study and break time once a second for as long as the app is open.
 *
 * Strict click-to-start rule: nothing counts until the user clicks to start a focus timer or a
 * break timer. Focus rounds never auto-start breaks, and breaks always count up and never auto-start
 * study sessions.
 *
 * Only one window counts, the one that holds a lock (Web Locks). The others show the same timer.
 */
import { truncate } from '@/shared/lib/truncate';
import { readTabStorage, writeTabStorage } from '@/shared/lib/storage';
import { toast } from '@/shared/ui';
import { ringBell, ringBreakBeep } from '../lib/bell';
import {
  forgetNotedTime,
  notedBreakTime,
  notedTime,
  noteBreak,
  noteStudied,
  storeNotedBreakTime,
  storeNotedTime,
} from '../lib/countedTime';
import { formatQuoteLine, nextQuote } from '../lib/nextQuote';
import { formatMinutes } from '../model/days';
import { breakSeconds as planBreakSeconds, getPlan } from '../model/plans';
import {
  currentSession,
  endOf,
  isBooked,
  isMostlyStudied,
  type BookedSession,
} from '../model/sessions';
import { advance, DEFAULT_BREAK_SECONDS } from '../model/timer';
import { useNotebookStore } from './notebookStore';
import { SESSION_TOAST, startSession } from './startTimers';
import { openStudyDialog } from './studyDialogStore';
import { findBreak, findSession, useStudyStore } from './studyStore';
import {
  adoptStoredTimer,
  getTimer,
  requestTimerPopoverOpen,
  setTimer,
  TIMER_KEY,
} from './timerStore';

const TICK_MS = 1000;
/** How often the time goes to the notes of this browser, and to the repository. */
const NOTE_EVERY = 5;
const STORE_EVERY = 60;
/** The booked session that this window has announced last. */
const ANNOUNCED_KEY = 'innki.study-announced';

let isCounting = false;
let ticks = 0;
/** The booked session that was going on at the last tick. */
let attended: BookedSession | null = null;

/** Call it once, when the app starts. Returns how to stop it, for tests. */
export function startStudyClock(): () => void {
  const count = () => {
    isCounting = true;
    return new Promise<void>(() => {});
  };
  if (navigator.locks) navigator.locks.request('innki.study', count).catch(() => {});
  else void count();
  const interval = setInterval(tick, TICK_MS);
  window.addEventListener('storage', ({ key }) => {
    if (key === TIMER_KEY) adoptStoredTimer();
  });
  return () => clearInterval(interval);
}

/** Loads the sessions and breaks of whoever is here now, and goes on with their timer. */
export async function loadStudy(): Promise<void> {
  if (!(await useStudyStore.getState().load())) return;
  const { source, setStudied, setBreakDuration } = useStudyStore.getState();
  if (!source) return;
  for (const [id, seconds] of Object.entries(notedTime(source))) {
    const session = findSession(id);
    if (session && session.studiedSeconds < seconds) setStudied(id, seconds);
  }
  for (const [id, seconds] of Object.entries(notedBreakTime(source))) {
    const studyBreak = findBreak(id);
    if (studyBreak && studyBreak.durationSeconds < seconds) setBreakDuration(id, seconds);
  }
  void storeNotedTime(source);
  void storeNotedBreakTime(source);
  if (getTimer()) return;
  adoptStoredTimer();
  const timer = getTimer();
  if (timer && timer.sessionId !== null && !findSession(timer.sessionId)) setTimer(null);
}

/** Before somebody else is here. Stores the time of the previous user and forgets everything of them. */
export async function leaveStudy(): Promise<void> {
  const { source, clear } = useStudyStore.getState();
  if (!source) return;
  tick();
  setTimer(null);
  attended = null;
  await Promise.all([
    storeNotedTime(source).catch(() => {}),
    storeNotedBreakTime(source).catch(() => {}),
  ]);
  forgetNotedTime();
  clear();
}

/** Before the page goes away or into the background. */
export function saveStudyTime(): void {
  tick();
  const { source } = useStudyStore.getState();
  noteAll();
  if (source) {
    void storeNotedTime(source);
    void storeNotedBreakTime(source);
  }
}

const unnoted = new Set<string>();
const unnotedBreaks = new Set<string>();

export function tick(): void {
  const now = Date.now();
  if (useStudyStore.getState().status !== 'ready') return;
  announceSessions(now);
  if (!isCounting) {
    ticks += 1;
    return;
  }

  if (getTimer()) countTimer(now);

  ticks += 1;
  if (ticks % NOTE_EVERY === 0) noteAll();
  if (ticks % STORE_EVERY === 0) {
    const { source } = useStudyStore.getState();
    if (source) {
      void storeNotedTime(source);
      void storeNotedBreakTime(source);
    }
  }
}

function countTimer(now: number): void {
  const timer = getTimer();
  if (!timer) return;
  const session = timer.sessionId ? findSession(timer.sessionId) : undefined;
  // Nothing after the end of a booked session belongs to its focus count.
  const end = timer.phase === 'focus' && session && isBooked(session) ? endOf(session) : Infinity;
  const step = advance(timer, Math.min(now, Math.max(end, timer.countedUntil)));
  if (step.timer !== timer) setTimer(step.timer, { isStored: ticks % NOTE_EVERY === 0 });
  if (timer.sessionId) addStudied(timer.sessionId, step.studiedSeconds);
  if (timer.breakId) addBreakDuration(timer.breakId, step.breakSeconds);

  if (step.wasInterrupted) {
    setTimer(step.timer);
    toast.info('Your timer is paused', {
      id: 'timer-paused',
      description: 'InnKI was closed or asleep, so that time was not counted.',
    });
    return;
  }

  if (step.focusFinished && now < end) {
    setTimer(step.timer);
    ringBell('break');
    requestTimerPopoverOpen();
    const minutes = Math.round((step.timer.breakTargetSeconds ?? DEFAULT_BREAK_SECONDS) / 60);
    toast.info(`Focus complete — ${formatMinutes(minutes)} break ready`, {
      id: 'timer-phase',
      description: 'Click Start break when you are ready. Nothing starts automatically.',
    });
  }

  if (step.breakBeep) ringBreakBeep(step.breakBeep);

  if (step.breakTargetReached) {
    setTimer(step.timer);
    requestTimerPopoverOpen();
    const minutes = Math.round((step.timer.breakTargetSeconds ?? DEFAULT_BREAK_SECONDS) / 60);
    toast.info(`${formatMinutes(minutes)} break reached`, {
      id: 'timer-phase',
      description: 'Still counting your break. Click when you are ready to study.',
    });
  }
}

function addStudied(sessionId: string, seconds: number): void {
  const session = findSession(sessionId);
  if (!session || seconds <= 0) return;
  useStudyStore.getState().setStudied(sessionId, session.studiedSeconds + seconds);
  unnoted.add(sessionId);
}

function addBreakDuration(breakId: string, seconds: number): void {
  const studyBreak = findBreak(breakId);
  if (!studyBreak || seconds <= 0) return;
  useStudyStore.getState().setBreakDuration(breakId, studyBreak.durationSeconds + seconds);
  unnotedBreaks.add(breakId);
}

function noteAll(): void {
  const { source } = useStudyStore.getState();
  const timer = getTimer();
  if (timer) setTimer(timer);
  for (const id of unnoted) {
    const session = findSession(id);
    if (source && session) noteStudied(source, id, session.studiedSeconds);
  }
  unnoted.clear();
  for (const id of unnotedBreaks) {
    const studyBreak = findBreak(id);
    if (source && studyBreak) noteBreak(source, id, studyBreak.durationSeconds);
  }
  unnotedBreaks.clear();
}

/** Announces when a booked session begins and when it ends (never auto-counts without a click). */
function announceSessions(now: number): void {
  const current = currentSession(useStudyStore.getState().sessions, now);
  if (current?.id === attended?.id) return;
  const previous = attended && findSession(attended.id);
  attended = current;
  if (previous && isBooked(previous) && now >= endOf(previous)) endSession(previous, now);
  if (!current || getTimer()?.sessionId === current.id) return;
  // Once is enough, also after a reload.
  if (readTabStorage(ANNOUNCED_KEY) === current.id) return;
  writeTabStorage(ANNOUNCED_KEY, current.id);
  if (isCounting) ringBell('focus');
  if (useNotebookStore.getState().isOnDashboard) return;
  toast.info(`${truncate(current.title, 60)}: it is time`, {
    id: SESSION_TOAST,
    description: `You booked ${formatMinutes(current.plannedMinutes)}. Click Start timer when you are ready.`,
    action: { label: 'Start timer', onClick: () => startSession(current) },
    duration: 20_000,
  });
}

/** Never opens a modal dialog by itself: pops open the non-blocking timer break button instead. */
function endSession(session: BookedSession, now: number): void {
  const activeTimer = getTimer();
  if (activeTimer?.sessionId === session.id) {
    const target =
      planBreakSeconds(getPlan(session.plan), activeTimer.round) || DEFAULT_BREAK_SECONDS;
    setTimer({
      sessionId: null,
      plan: session.plan,
      phase: 'break',
      round: activeTimer.round,
      elapsed: 0,
      isRunning: false,
      countedUntil: now,
      breakKind: 'planned',
      breakTargetSeconds: target,
      resumeFocusElapsed: null,
      breakId: null,
      beepedHalves: 0,
    });
    requestTimerPopoverOpen();
  }
  noteAll();
  const { source } = useStudyStore.getState();
  if (source) {
    void storeNotedTime(source);
    void storeNotedBreakTime(source);
  }
  if (isCounting) ringBell('break');
  const title = `${truncate(session.title, 60)}: time is up`;
  if (session.goals.length > 0) {
    toast.info(title, {
      id: SESSION_TOAST,
      description: 'Did you reach your goals?',
      action: {
        label: 'Look back',
        onClick: () => openStudyDialog({ type: 'review', sessionId: session.id }),
      },
      duration: Infinity,
    });
  } else {
    toast.info(title, {
      id: SESSION_TOAST,
      description: formatQuoteLine(nextQuote(isMostlyStudied(session) ? 'good' : 'bad')),
      duration: 15_000,
    });
  }
}
