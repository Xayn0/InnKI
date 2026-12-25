/**
 * Study time that is counted but not stored yet. It is noted down in this browser as well, because a
 * page that closes, or one without a connection, cannot reach the account any more.
 */
import { PersistenceError, type Repositories } from '@/services/persistence';
import { readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';

const KEY = 'innki.study-time';
/** What the database accepts for one session. */
const MAX_SECONDS = 24 * 60 * 60;

interface Note {
  owner: string | null;
  /** The total of each session, by its id. */
  seconds: Record<string, number>;
}

const ownerOf = ({ accountId }: Repositories) => accountId ?? null;

export function noteStudied(source: Repositories, sessionId: string, seconds: number): void {
  const total = Math.min(MAX_SECONDS, Math.floor(seconds));
  const note: Note = {
    owner: ownerOf(source),
    seconds: { ...notedTime(source), [sessionId]: total },
  };
  writeStorage(KEY, JSON.stringify(note));
}

/** Empty when the note is about somebody else. */
export function notedTime(source: Repositories): Record<string, number> {
  try {
    const note = JSON.parse(readStorage(KEY) ?? 'null') as Note | null;
    return note?.owner === ownerOf(source) ? note.seconds : {};
  } catch {
    return {};
  }
}

/** Stores what is noted down. What does not get through stays there for the next time. */
export async function storeNotedTime(source: Repositories): Promise<void> {
  for (const [id, seconds] of Object.entries(notedTime(source))) {
    try {
      await source.study.recordStudied(id, seconds);
    } catch (error) {
      const isGone = error instanceof PersistenceError && error.code === 'not-found';
      if (!isGone) return;
    }
    const rest = notedTime(source);
    // More has been counted while it was on its way.
    if (rest[id] === seconds) delete rest[id];
    if (Object.keys(rest).length === 0) removeStorage(KEY);
    else writeStorage(KEY, JSON.stringify({ owner: ownerOf(source), seconds: rest }));
  }
}

export function forgetNotedTime(): void {
  removeStorage(KEY);
}
