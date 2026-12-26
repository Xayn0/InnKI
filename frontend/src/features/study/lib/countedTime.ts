/**
 * Study and break time that is counted but not stored yet. It is noted down in this browser as well,
 * because a page that closes, or one without a connection, cannot reach the account any more.
 */
import { PersistenceError, type Repositories } from '@/services/persistence';
import { readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';

const KEY = 'innki.study-time';
const BREAK_KEY = 'innki.study-break-time';
/** What the database accepts for one session or break. */
const MAX_SECONDS = 24 * 60 * 60;

interface Note {
  owner: string | null;
  /** The total of each session or break, by its id. */
  seconds: Record<string, number>;
}

const ownerOf = ({ accountId }: Repositories) => accountId ?? null;

function noteIn(key: string, source: Repositories, id: string, seconds: number): void {
  const total = Math.min(MAX_SECONDS, Math.floor(seconds));
  const note: Note = {
    owner: ownerOf(source),
    seconds: { ...readNote(key, source), [id]: total },
  };
  writeStorage(key, JSON.stringify(note));
}

function readNote(key: string, source: Repositories): Record<string, number> {
  try {
    const note = JSON.parse(readStorage(key) ?? 'null') as Note | null;
    return note?.owner === ownerOf(source) ? note.seconds : {};
  } catch {
    return {};
  }
}

async function storeNote(
  key: string,
  source: Repositories,
  record: (id: string, seconds: number) => Promise<void>,
): Promise<void> {
  for (const [id, seconds] of Object.entries(readNote(key, source))) {
    try {
      await record(id, seconds);
    } catch (error) {
      const isGone = error instanceof PersistenceError && error.code === 'not-found';
      if (!isGone) return;
    }
    const rest = readNote(key, source);
    // More has been counted while it was on its way.
    if (rest[id] === seconds) delete rest[id];
    if (Object.keys(rest).length === 0) removeStorage(key);
    else writeStorage(key, JSON.stringify({ owner: ownerOf(source), seconds: rest }));
  }
}

export function noteStudied(source: Repositories, sessionId: string, seconds: number): void {
  noteIn(KEY, source, sessionId, seconds);
}

/** Empty when the note is about somebody else. */
export function notedTime(source: Repositories): Record<string, number> {
  return readNote(KEY, source);
}

/** Stores what is noted down. What does not get through stays there for the next time. */
export async function storeNotedTime(source: Repositories): Promise<void> {
  await storeNote(KEY, source, (id, seconds) => source.study.recordStudied(id, seconds));
}

export function noteBreak(source: Repositories, breakId: string, seconds: number): void {
  noteIn(BREAK_KEY, source, breakId, seconds);
}

export function notedBreakTime(source: Repositories): Record<string, number> {
  return readNote(BREAK_KEY, source);
}

export async function storeNotedBreakTime(source: Repositories): Promise<void> {
  await storeNote(BREAK_KEY, source, (id, seconds) => source.study.recordBreak(id, seconds));
}

export function forgetNotedTime(): void {
  removeStorage(KEY);
  removeStorage(BREAK_KEY);
}
