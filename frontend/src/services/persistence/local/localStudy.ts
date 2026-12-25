/** StudyRepository for guests (Repository pattern), in a small IndexedDB database of its own. */
import type { DBSchema } from 'idb';
import { PersistenceError } from '../errors';
import type { StudyRepository, StudySession } from '../types';
import { createConnection } from './connection';

interface StudySchema extends DBSchema {
  sessions: { key: string; value: StudySession };
}

export function createLocalStudy(name: string): StudyRepository {
  const database = createConnection<StudySchema>(name, (db) => {
    db.createObjectStore('sessions', { keyPath: 'id' });
  });

  /** Reads and writes in one transaction, so that two windows cannot undo each other's changes. */
  async function change(id: string, update: (session: StudySession) => StudySession) {
    const tx = (await database()).transaction('sessions', 'readwrite');
    const session = await tx.store.get(id);
    if (session) await tx.store.put(update(session));
    await tx.done;
    if (!session) throw new PersistenceError('not-found', 'This session no longer exists.');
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
  };
}
