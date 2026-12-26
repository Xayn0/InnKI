/** StudyRepository for guests (Repository pattern), in a small IndexedDB database of its own. */
import type { DBSchema } from 'idb';
import { PersistenceError } from '../errors';
import type { StudyBreak, StudyRepository, StudySession } from '../types';
import { createConnection } from './connection';

interface StudySchema extends DBSchema {
  sessions: { key: string; value: StudySession };
  breaks: { key: string; value: StudyBreak };
}

export function createLocalStudy(name: string): StudyRepository {
  const database = createConnection<StudySchema>(
    name,
    (db) => {
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('breaks')) {
        db.createObjectStore('breaks', { keyPath: 'id' });
      }
    },
    2,
  );

  /** Reads and writes in one transaction, so that two windows cannot undo each other's changes. */
  async function change(id: string, update: (session: StudySession) => StudySession) {
    const tx = (await database()).transaction('sessions', 'readwrite');
    const session = await tx.store.get(id);
    if (session) await tx.store.put(update(session));
    await tx.done;
    if (!session) throw new PersistenceError('not-found', 'This session no longer exists.');
  }

  async function changeBreak(id: string, update: (studyBreak: StudyBreak) => StudyBreak) {
    const tx = (await database()).transaction('breaks', 'readwrite');
    const studyBreak = await tx.store.get(id);
    if (studyBreak) await tx.store.put(update(studyBreak));
    await tx.done;
    if (!studyBreak) throw new PersistenceError('not-found', 'This break no longer exists.');
  }

  return {
    async listSessions() {
      return (await database()).getAll('sessions');
    },

    async addSession(session) {
      const tx = (await database()).transaction('sessions', 'readwrite');
      if (!(await tx.store.get(session.id))) await tx.store.put(session);
      await tx.done;
    },

    updateSession: (id, patch) => change(id, (session) => ({ ...session, ...patch })),

    recordStudied: (id, seconds) =>
      change(id, (session) => ({
        ...session,
        studiedSeconds: Math.max(session.studiedSeconds, seconds),
      })),

    async deleteSession(id) {
      await (await database()).delete('sessions', id);
    },

    async listBreaks() {
      return (await database()).getAll('breaks');
    },

    async addBreak(studyBreak) {
      const tx = (await database()).transaction('breaks', 'readwrite');
      if (!(await tx.store.get(studyBreak.id))) await tx.store.put(studyBreak);
      await tx.done;
    },

    recordBreak: (id, seconds) =>
      changeBreak(id, (studyBreak) => ({
        ...studyBreak,
        durationSeconds: Math.max(studyBreak.durationSeconds, seconds),
      })),

    updateBreakTarget: (id, targetSeconds) =>
      changeBreak(id, (studyBreak) => ({ ...studyBreak, targetSeconds })),

    async deleteBreak(id) {
      await (await database()).delete('breaks', id);
    },
  };
}
