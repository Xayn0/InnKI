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
import { formatClock, formatMinutes } from '../model/days';
import { breakSeconds as planBreakSeconds, getPlan } from '../model/plans';
import {
  currentSession,
  endOf,
  isBooked,
  isMostlyStudied,
  type BookedSession,
} from '../model/sessions';
import { advance, DEFAULT_BREAK_SECONDS, isBreakWaiting, shownSeconds } from '../model/timer';
import { useNotebookStore } from './notebookStore';
import { SESSION_TOAST, startSession } from './startTimers';
import { openStudyDialog } from './studyDialogStore';
import { useStudyReportStore } from './studyReportStore';
import { findBreak, findSession, useStudyStore } from './studyStore';
import {
  adoptStoredTimer,
  getTimer,
  requestTimerPopoverOpen,
  setTimer,
  TIMER_KEY,
  useTimerStore,
} from './timerStore';

const TICK_MS = 1000;

const NOTE_EVERY = 5;
const STORE_EVERY = 60;

const ANNOUNCED_KEY = 'innki.study-announced';

let isCounting = false;
let ticks = 0;

let attended: BookedSession | null = null;

function syncWindowTitle(now = Date.now()): void {
  const timer = getTimer();
  if (!timer) {
    if (document.title !== 'InnKI') document.title = 'InnKI';
    return;
  }
  const shown = advance(timer, now).timer;
  const waiting = isBreakWaiting(shown);
  const isBreak = shown.phase === 'break';
  const clock = formatClock(shownSeconds(shown));
  const next = waiting
    ? 'Break ready · InnKI'
    : isBreak
      ? `Break ${clock} · InnKI`
      : `${clock} · InnKI`;
  if (document.title !== next) document.title = next;
}

export function startStudyClock(): () => void {
  const count = () => {
    isCounting = true;
    return new Promise<void>(() => {});
  };
  if (navigator.locks) navigator.locks.request('innki.study', count).catch(() => {});
  else void count();
  syncWindowTitle();
  const unsubscribeTitle = useTimerStore.subscribe(() => syncWindowTitle());
  const interval = setInterval(tick, TICK_MS);
  const onStorage = ({ key }: StorageEvent) => {
    if (key === TIMER_KEY) adoptStoredTimer();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    clearInterval(interval);
    unsubscribeTitle();
    window.removeEventListener('storage', onStorage);
    document.title = 'InnKI';
  };
}

export async function loadStudy(): Promise<void> {
  if (!(await useStudyStore.getState().load())) return;
  const { source, setStudied, setBreakDuration } = useStudyStore.getState();
  if (!source) return;
  void useStudyReportStore.getState().load(source.accountId ?? null);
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
  useStudyReportStore.getState().clear();
  clear();
}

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
  syncWindowTitle(now);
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

function announceSessions(now: number): void {
  const current = currentSession(useStudyStore.getState().sessions, now);
  if (current?.id === attended?.id) return;
  const previous = attended && findSession(attended.id);
  attended = current;
  if (previous && isBooked(previous) && now >= endOf(previous)) endSession(previous, now);
  if (!current || getTimer()?.sessionId === current.id) return;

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
