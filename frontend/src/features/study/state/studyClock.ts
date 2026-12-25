/**
 * Counts study time, once a second for as long as the app is open:
 *   - while a timer runs, its work counts, also when InnKI is in the background;
 *   - without a timer, a booked session counts while InnKI is on the screen.
 *
 * Only one window counts, the one that holds a lock (Web Locks). The others show the same timer.
 */
import { truncate } from '@/shared/lib/truncate';
import { readStorage, readTabStorage, writeStorage, writeTabStorage } from '@/shared/lib/storage';
import { toast } from '@/shared/ui';
import { ringBell } from '../lib/bell';
import { forgetNotedTime, notedTime, noteStudied, storeNotedTime } from '../lib/countedTime';
import { formatQuoteLine, nextQuote } from '../lib/nextQuote';
import { formatMinutes } from '../model/days';
import {
  currentSession,
  endOf,
  isBooked,
  isMostlyStudied,
  startOf,
  type BookedSession,
} from '../model/sessions';
import { advance, MAX_GAP_MS } from '../model/timer';
import { useNotebookStore } from './notebookStore';
import { SESSION_TOAST, startSession } from './startTimers';
import { openStudyDialog } from './studyDialogStore';
import { findSession, useStudyStore } from './studyStore';
import { adoptStoredTimer, getTimer, setTimer, TIMER_KEY } from './timerStore';

const TICK_MS = 1000;
/** How often the time goes to the notes of this browser, and to the repository. */
const NOTE_EVERY = 5;
const STORE_EVERY = 60;
/** Says that a window other than the counting one is on the screen. */
const SEEN_KEY = 'innki.study-seen';
const SEEN_MS = 5000;
/** The booked session that this window has announced last. */
const ANNOUNCED_KEY = 'innki.study-announced';

let isCounting = false;
let ticks = 0;
let countedUntil = Date.now();
/** The booked session that was going on at the last tick. */
let attended: BookedSession | null = null;

/** Call it once, when the app starts. Returns how to stop it, for tests. */
export function startStudyClock(): () => void {
  countedUntil = Date.now();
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

/** Loads the sessions of whoever is here now, and goes on with their timer. */
export async function loadStudy(): Promise<void> {
  if (!(await useStudyStore.getState().load())) return;
  const { source, setStudied } = useStudyStore.getState();
  if (!source) return;
  for (const [id, seconds] of Object.entries(notedTime(source))) {
    const session = findSession(id);
    if (session && session.studiedSeconds < seconds) setStudied(id, seconds);
  }
  void storeNotedTime(source);
  if (getTimer()) return;
  adoptStoredTimer();
  const timer = getTimer();
  if (timer && !findSession(timer.sessionId)) setTimer(null);
}

/** Before somebody else is here. Stores the time of the previous user and forgets everything of them. */
export async function leaveStudy(): Promise<void> {
  const { source, clear } = useStudyStore.getState();
  if (!source) return;
  tick();
  setTimer(null);
  attended = null;
  await storeNotedTime(source).catch(() => {});
  forgetNotedTime();
  clear();
}

/** Before the page goes away or into the background. */
export function saveStudyTime(): void {
  tick();
  const { source } = useStudyStore.getState();
  noteAll();
  if (source) void storeNotedTime(source);
}

const unnoted = new Set<string>();

export function tick(): void {
  const now = Date.now();
  const isOnScreen = document.visibilityState === 'visible';
  if (useStudyStore.getState().status !== 'ready') {
    countedUntil = now;
    return;
  }
  announceSessions(now);
  if (!isCounting) {
    if (isOnScreen && ticks % 2 === 0) writeStorage(SEEN_KEY, String(now));
    ticks += 1;
    return;
  }

  if (getTimer()) countTimer(now);
  else if (isOnScreen || now - Number(readStorage(SEEN_KEY)) < SEEN_MS) countPresence(now);
  countedUntil = now;

  ticks += 1;
  if (ticks % NOTE_EVERY === 0) noteAll();
  if (ticks % STORE_EVERY === 0) {
    const { source } = useStudyStore.getState();
    if (source) void storeNotedTime(source);
  }
}

function countTimer(now: number): void {
  const timer = getTimer();
  if (!timer) return;
  const session = findSession(timer.sessionId);
  // Nothing after the end of a booked session belongs to it.
  const end = session && isBooked(session) ? endOf(session) : Infinity;
  const step = advance(timer, Math.min(now, Math.max(end, timer.countedUntil)));
  if (step.timer !== timer) setTimer(step.timer, { isStored: ticks % NOTE_EVERY === 0 });
  addStudied(timer.sessionId, step.studiedSeconds);

  if (step.wasInterrupted) {
    setTimer(step.timer);
    toast.info('Your timer is paused', {
      id: 'timer-paused',
      description: 'InnKI was closed or asleep, so that time was not counted.',
    });
  } else if (step.begun && now < end) {
    ringBell(step.begun);
    const isBreak = step.begun === 'break';
    toast.info(isBreak ? 'Time for a break' : 'Back to work', {
      id: 'timer-phase',
      description: isBreak ? 'Get up, drink something, look out of a window.' : undefined,
    });
  }
}

function countPresence(now: number): void {
  const session = currentSession(useStudyStore.getState().sessions, now);
  const passed = now - Math.max(countedUntil, session ? startOf(session) : 0);
  if (session && passed > 0 && passed <= MAX_GAP_MS) addStudied(session.id, passed / 1000);
}

function addStudied(sessionId: string, seconds: number): void {
  const session = findSession(sessionId);
  if (!session || seconds <= 0) return;
  useStudyStore.getState().setStudied(sessionId, session.studiedSeconds + seconds);
  unnoted.add(sessionId);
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
}

/** Says when a booked session begins, and when it is over. */
function announceSessions(now: number): void {
  const current = currentSession(useStudyStore.getState().sessions, now);
  if (current?.id === attended?.id) return;
  const previous = attended && findSession(attended.id);
  attended = current;
  if (previous && isBooked(previous) && now >= endOf(previous)) endSession(previous);
  if (!current || getTimer()?.sessionId === current.id) return;
  // Once is enough, also after a reload.
  if (readTabStorage(ANNOUNCED_KEY) === current.id) return;
  writeTabStorage(ANNOUNCED_KEY, current.id);
  if (isCounting) ringBell('focus');
  if (useNotebookStore.getState().isOnDashboard) return;
  toast.info(`${truncate(current.title, 60)}: it is time`, {
    id: SESSION_TOAST,
    description: `You booked ${formatMinutes(current.plannedMinutes)}. It counts while InnKI is open.`,
    action: { label: 'Start timer', onClick: () => startSession(current) },
    duration: 20_000,
  });
}

/** Never opens a dialog by itself: somebody may be in the middle of a line. */
function endSession(session: BookedSession): void {
  if (getTimer()?.sessionId === session.id) setTimer(null);
  noteAll();
  const { source } = useStudyStore.getState();
  if (source) void storeNotedTime(source);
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
