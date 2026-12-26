/**
 * The study sessions and breaks of whoever is here, mirrored from the active repository. Changes show
 * at once and are taken back if they cannot be stored. Actions report failures themselves, so nothing
 * rejects.
 */
import { create } from 'zustand';
import {
  getRepositories,
  PersistenceError,
  type Repositories,
  type StudyBreak,
  type StudySession,
  type StudySessionPatch,
} from '@/services/persistence';
import { toast } from '@/shared/ui';

interface StudyState {
  status: 'loading' | 'ready' | 'failed';
  sessions: StudySession[];
  breaks: StudyBreak[];
  /** Where the data comes from. It stays the old one while the user signs in or out. */
  source: Repositories | null;

  /** Resolves to false when the sessions could not be loaded, which is then the status. */
  load(): Promise<boolean>;
  add(session: StudySession): Promise<boolean>;
  update(id: string, patch: StudySessionPatch): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  /** Only here. The study clock stores it. */
  setStudied(id: string, seconds: number): void;

  addBreak(studyBreak: StudyBreak): Promise<boolean>;
  updateBreakTarget(id: string, targetSeconds: number | null): Promise<boolean>;
  removeBreak(id: string): Promise<boolean>;
  /** Only here. The study clock stores it. */
  setBreakDuration(id: string, seconds: number): void;

  clear(): void;
}

export const useStudyStore = create<StudyState>()((set, get) => {
  /** Shows a session change right away. `undo` runs when storing it has failed. */
  async function save(
    change: (sessions: StudySession[]) => StudySession[],
    undo: (sessions: StudySession[]) => StudySession[],
    store: (source: Repositories) => Promise<void>,
  ): Promise<boolean> {
    const { source } = get();
    if (!source) return false;
    set(({ sessions }) => ({ sessions: change(sessions) }));
    try {
      await store(source);
      return true;
    } catch (error) {
      if (get().source === source) {
        set(({ sessions }) => ({ sessions: undo(sessions) }));
        toast.error('Your study session was not saved', {
          id: 'study-not-saved',
          description:
            error instanceof PersistenceError ? error.message : 'Something went wrong. Try again.',
        });
      }
      return false;
    }
  }

  async function saveBreak(
    change: (breaks: StudyBreak[]) => StudyBreak[],
    undo: (breaks: StudyBreak[]) => StudyBreak[],
    store: (source: Repositories) => Promise<void>,
  ): Promise<boolean> {
    const { source } = get();
    if (!source) return false;
    set(({ breaks }) => ({ breaks: change(breaks) }));
    try {
      await store(source);
      return true;
    } catch (error) {
      if (get().source === source) {
        set(({ breaks }) => ({ breaks: undo(breaks) }));
        toast.error('Your break was not saved', {
          id: 'study-break-not-saved',
          description:
            error instanceof PersistenceError ? error.message : 'Something went wrong. Try again.',
        });
      }
      return false;
    }
  }

  return {
    status: 'loading',
    sessions: [],
    breaks: [],
    source: null,

    async load() {
      const source = getRepositories();
      const isNew = get().source?.study !== source.study;
      set(isNew ? { status: 'loading', sessions: [], breaks: [], source } : { source });
      try {
        const [storedSessions, storedBreaks] = await Promise.all([
          source.study.listSessions(),
          source.study.listBreaks().catch((error: unknown) => {
            console.warn('The study breaks could not be loaded', error);
            return get().breaks;
          }),
        ]);
        if (get().source !== source) return false;
        // What was counted here and is not stored yet must not go back.
        const counted = new Map(get().sessions.map((s) => [s.id, s.studiedSeconds]));
        const sessions = storedSessions.map((session) => ({
          ...session,
          studiedSeconds: Math.max(session.studiedSeconds, counted.get(session.id) ?? 0),
        }));
        const countedBreaks = new Map(get().breaks.map((b) => [b.id, b.durationSeconds]));
        const breaks = storedBreaks.map((studyBreak) => ({
          ...studyBreak,
          durationSeconds: Math.max(
            studyBreak.durationSeconds,
            countedBreaks.get(studyBreak.id) ?? 0,
          ),
        }));
        set({ status: 'ready', sessions, breaks });
        return true;
      } catch (error) {
        console.warn('The study sessions could not be loaded', error);
        // An older list is better than none.
        if (get().source === source && get().status !== 'ready') set({ status: 'failed' });
        return false;
      }
    },

    add(session) {
      return save(
        (sessions) => [...sessions, session],
        (sessions) => sessions.filter(({ id }) => id !== session.id),
        ({ study }) => study.addSession(session),
      );
    },

    update(id, patch) {
      const before = get().sessions.find((session) => session.id === id);
      const replace = (change: StudySessionPatch) => (sessions: StudySession[]) =>
        sessions.map((session) => (session.id === id ? { ...session, ...change } : session));
      // The time that has been counted in the meantime stays.
      const { studiedSeconds: _, ...previous } = before ?? { studiedSeconds: 0 };
      return save(replace(patch), replace(previous), ({ study }) => study.updateSession(id, patch));
    },

    remove(id) {
      const before = get().sessions.find((session) => session.id === id);
      return save(
        (sessions) => sessions.filter((session) => session.id !== id),
        (sessions) => (before ? [...sessions, before] : sessions),
        ({ study }) => study.deleteSession(id),
      );
    },

    setStudied(id, studiedSeconds) {
      set(({ sessions }) => ({
        sessions: sessions.map((session) =>
          session.id === id ? { ...session, studiedSeconds } : session,
        ),
      }));
    },

    addBreak(studyBreak) {
      return saveBreak(
        (breaks) => [...breaks, studyBreak],
        (breaks) => breaks.filter(({ id }) => id !== studyBreak.id),
        ({ study }) => study.addBreak(studyBreak),
      );
    },

    updateBreakTarget(id, targetSeconds) {
      const before = get().breaks.find((studyBreak) => studyBreak.id === id);
      return saveBreak(
        (breaks) => breaks.map((b) => (b.id === id ? { ...b, targetSeconds } : b)),
        (breaks) =>
          breaks.map((b) =>
            b.id === id ? { ...b, targetSeconds: before?.targetSeconds ?? null } : b,
          ),
        async ({ study }) => {
          if (study.updateBreakTarget) await study.updateBreakTarget(id, targetSeconds);
        },
      );
    },

    removeBreak(id) {
      const before = get().breaks.find((studyBreak) => studyBreak.id === id);
      return saveBreak(
        (breaks) => breaks.filter((b) => b.id !== id),
        (breaks) => (before ? [...breaks, before] : breaks),
        ({ study }) => study.deleteBreak(id),
      );
    },

    setBreakDuration(id, durationSeconds) {
      set(({ breaks }) => ({
        breaks: breaks.map((studyBreak) =>
          studyBreak.id === id ? { ...studyBreak, durationSeconds } : studyBreak,
        ),
      }));
    },

    clear: () => set({ status: 'loading', sessions: [], breaks: [], source: null }),
  };
});

export function findSession(id: string): StudySession | undefined {
  return useStudyStore.getState().sessions.find((session) => session.id === id);
}

export function findBreak(id: string): StudyBreak | undefined {
  return useStudyStore.getState().breaks.find((studyBreak) => studyBreak.id === id);
}
