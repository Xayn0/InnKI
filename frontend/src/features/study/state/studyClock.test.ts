/** Counting study and break time, from the first tick to the repository, with a controlled clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PersistenceError,
  type Repositories,
  type StudyBreak,
  type StudySession,
} from '@/services/persistence';
import { useToastStore } from '@/shared/ui/toastStore';
import { formatQuoteLine } from '../lib/nextQuote';
import { booked, HOUR, MINUTE, NOON } from '../testing/fixtures';
import { leaveStudy, loadStudy, saveStudyTime, startStudyClock } from './studyClock';
import { useStudyDialogStore } from './studyDialogStore';
import { findSession, useStudyStore } from './studyStore';
import { startSession, startStudying } from './startTimers';
import { endBreak, finishTimer, pauseTimer, resumeTimer, startBreakNow } from './timerActions';
import { getTimer, useTimerStore } from './timerStore';

const active = vi.hoisted(() => ({ repositories: null as unknown }));
vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRepositories: () => active.repositories,
}));

let stored: Map<string, StudySession>;
let storedBreaks: Map<string, StudyBreak>;
let isOffline: boolean;
let stopClock = () => {};

function createRepositories(accountId?: string): Repositories {
  const change = (id: string, update: Partial<StudySession>) => {
    if (isOffline) throw new PersistenceError('network', 'You are offline.');
    const session = stored.get(id);
    if (!session) throw new PersistenceError('not-found', 'Gone.');
    stored.set(id, { ...session, ...update });
  };
  const changeBreak = (id: string, update: Partial<StudyBreak>) => {
    if (isOffline) throw new PersistenceError('network', 'You are offline.');
    const item = storedBreaks.get(id);
    if (!item) throw new PersistenceError('not-found', 'Gone.');
    storedBreaks.set(id, { ...item, ...update });
  };
  const study: Repositories['study'] = {
    listSessions: async () => [...stored.values()],
    addSession: async (session) => void stored.set(session.id, session),
    updateSession: async (id, patch) => change(id, patch),
    recordStudied: async (id, studiedSeconds) => change(id, { studiedSeconds }),
    deleteSession: async (id) => void stored.delete(id),
    listBreaks: async () => [...storedBreaks.values()],
    addBreak: async (studyBreak) => void storedBreaks.set(studyBreak.id, studyBreak),
    recordBreak: async (id, durationSeconds) => changeBreak(id, { durationSeconds }),
    updateBreakTarget: async (id, targetSeconds) => changeBreak(id, { targetSeconds }),
    deleteBreak: async (id) => void storedBreaks.delete(id),
  };
  return { study, accountId } as Repositories;
}

const lastToast = () => useToastStore.getState().toasts.at(-1);
const minutesOf = (id: string) => Math.round((findSession(id)?.studiedSeconds ?? 0) / 60);
const storedMinutes = (id: string) => Math.round((stored.get(id)?.studiedSeconds ?? 0) / 60);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers({ now: NOON });
  localStorage.clear();
  sessionStorage.clear();
  stored = new Map();
  storedBreaks = new Map();
  isOffline = false;
  active.repositories = createRepositories();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});

afterEach(async () => {
  await leaveStudy();
  stopClock();
  useToastStore.setState({ toasts: [] });
  useStudyDialogStore.setState({ dialog: null });
  useTimerStore.setState({ popoverPromptVersion: 0 });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function begin(...sessions: StudySession[]): Promise<void> {
  for (const session of sessions) stored.set(session.id, session);
  stopClock = startStudyClock();
  await loadStudy();
}

describe('a booked session (strict click-to-start)', () => {
  it('announces when it begins and ends without auto-counting study time', async () => {
    const session = booked(NOON.getTime() + 2 * MINUTE);
    await begin(session);
    await pass(MINUTE);
    expect(useToastStore.getState().toasts).toEqual([]);

    await pass(11 * MINUTE);
    expect(lastToast()?.message).toBe('Linear algebra: it is time');
    expect(minutesOf(session.id)).toBe(0);

    await pass(60 * MINUTE);
    expect(minutesOf(session.id)).toBe(0);
    expect(lastToast()?.message).toBe('Linear algebra: time is up');
  });

  it('pops up a waiting break button when a timed booked session finishes without starting the break', async () => {
    const session = booked(NOON.getTime());
    await begin(session);
    startSession(session);
    await pass(26 * MINUTE);
    // First 25-minute Pomodoro finishes and waits for the user to click Start break.
    expect(minutesOf(session.id)).toBe(25);
    expect(getTimer()).toMatchObject({ phase: 'break', isRunning: false, breakId: null });
    expect(useTimerStore.getState().popoverPromptVersion).toBe(1);

    // Clicking Start break counts upward and saves break stats.
    await startBreakNow();
    await pass(6 * MINUTE);
    expect(getTimer()?.elapsed).toBeCloseTo(6 * 60, 0);
    expect(useTimerStore.getState().popoverPromptVersion).toBe(2);
    await endBreak({ startFocus: false });
    expect(getTimer()).toMatchObject({ phase: 'focus', round: 2, isRunning: false });
    const [logged] = [...storedBreaks.values()];
    expect(logged?.durationSeconds).toBeCloseTo(6 * 60, 0);
  });

  it('asks about the goals at the end of a timed booked session without getting in the way', async () => {
    const goals = [{ text: 'Sheet 3', isReached: null, note: '' }];
    const session = booked(NOON.getTime(), 0, { goals });
    await begin(session);
    startSession(session);
    await pass(61 * MINUTE);
    expect(useStudyDialogStore.getState().dialog).toBeNull();
    expect(lastToast()).toMatchObject({ description: 'Did you reach your goals?' });
    // Session ended -> waiting break prompt popped up without starting.
    expect(getTimer()).toMatchObject({ sessionId: null, phase: 'break', isRunning: false });
    lastToast()?.action?.onClick();
    expect(useStudyDialogStore.getState().dialog).toEqual({
      type: 'review',
      sessionId: session.id,
    });
  });
});

describe('breaks and timers without a booking', () => {
  it('becomes a session of its own and pauses cleanly during a mid-session break', async () => {
    await begin();
    await startStudying('freestyle', 'math');
    await pass(10 * MINUTE);
    await startBreakNow();
    await pass(4 * MINUTE);
    expect(getTimer()?.phase).toBe('break');
    await endBreak({ startFocus: true });
    await pass(5 * MINUTE);
    pauseTimer();
    await pass(10 * MINUTE);
    resumeTimer();
    await pass(1 * MINUTE);
    await finishTimer();
    await pass(0);
    const [session] = [...stored.values()];
    expect(session).toMatchObject({ plannedMinutes: null, notebookId: 'math', plan: 'freestyle' });
    expect(storedMinutes(session?.id ?? '')).toBe(16);
    const [studyBreak] = [...storedBreaks.values()];
    expect(studyBreak).toMatchObject({ kind: 'mid-session', sessionId: session?.id });
    expect(studyBreak?.durationSeconds).toBeCloseTo(4 * 60, 0);
  });

  it('tracks a standalone break and never starts a study session when it ends', async () => {
    await begin();
    await startBreakNow(5 * 60);
    await pass(3 * MINUTE);
    await endBreak({ startFocus: false });
    expect(getTimer()).toBeNull();
    expect(stored.size).toBe(0);
    const [studyBreak] = [...storedBreaks.values()];
    expect(studyBreak).toMatchObject({ kind: 'standalone', sessionId: null });
    expect(studyBreak?.durationSeconds).toBeCloseTo(3 * 60, 0);
  });

  it('leaves nothing behind when it was a mistake', async () => {
    await begin();
    await startStudying('pomodoro', null);
    await pass(20 * 1000);
    await finishTimer();
    expect(stored.size).toBe(0);
  });

  it('counts for the booked session of the moment', async () => {
    const session = booked(NOON.getTime() + 10 * MINUTE);
    await begin(session);
    await startStudying('freestyle', null);
    expect(getTimer()?.sessionId).toBe(session.id);
    expect(stored.size).toBe(1);
  });

  it('is paused when the laptop was asleep', async () => {
    await begin();
    await startStudying('freestyle', null);
    await pass(10 * MINUTE);
    vi.setSystemTime(Date.now() + 5 * HOUR);
    await pass(1000);
    expect(getTimer()).toMatchObject({ isRunning: false, elapsed: 600 });
    expect(lastToast()?.message).toBe('Your timer is paused');
  });
});

describe('losing nothing', () => {
  it('keeps what was counted offline with a timer, and stores it later', async () => {
    const session = booked(NOON.getTime());
    await begin(session);
    startSession(session);
    isOffline = true;
    await pass(20 * MINUTE);
    expect(storedMinutes(session.id)).toBe(0);

    // The page is closed and opened again.
    useStudyStore.getState().clear();
    isOffline = false;
    await loadStudy();
    await pass(0);
    expect(minutesOf(session.id)).toBe(20);
    expect(storedMinutes(session.id)).toBe(20);
  });

  it('goes on with the timer after a reload', async () => {
    await begin();
    await startStudying('freestyle', null);
    await pass(10 * MINUTE);
    saveStudyTime();
    useStudyStore.getState().clear();
    useTimerStore.setState({ timer: null });
    await loadStudy();
    await pass(5 * MINUTE);
    expect(getTimer()?.elapsed).toBeCloseTo(15 * 60, 0);
  });

  it('leaves nothing for the next person at the same device', async () => {
    active.repositories = createRepositories('ada');
    await begin();
    await startStudying('freestyle', null);
    await pass(10 * MINUTE);
    await leaveStudy();
    expect(getTimer()).toBeNull();
    expect(useStudyStore.getState().sessions).toEqual([]);
    expect(Object.keys(localStorage)).not.toContain('innki.timer');
    expect(Object.keys(localStorage)).not.toContain('innki.study-time');
    expect(storedMinutes([...stored.keys()][0] ?? '')).toBe(10);
  });
});

describe('formatQuoteLine', () => {
  it('keeps the author on deep quotes and leaves plain quips unquoted', () => {
    expect(formatQuoteLine({ text: 'We are what we repeatedly do.', author: 'Will Durant' })).toBe(
      '“We are what we repeatedly do.” — Will Durant',
    );
    expect(formatQuoteLine({ text: 'Nice work, desk warrior.' })).toBe('Nice work, desk warrior.');
  });
});
