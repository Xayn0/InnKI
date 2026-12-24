/**
 * Whether the AI hears the titles of the other documents, so that it can ask for some of them. Off until the
 * user turns it on, and remembered in this browser for each account: the next person at a shared device
 * has not agreed to anything.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getRepositories, useRepositories, type Repositories } from '@/services/persistence';

/** What the settings and the list of notes call it. */
export const LOOKS_INTO_NOTES = 'Look into my other notes when it helps';

interface NoteAccessState {
  /** Ids of accounts, or `GUEST`. */
  allowedBy: readonly string[];
}

const GUEST = 'guest';

export const useNoteAccessStore = create<NoteAccessState>()(
  persist((): NoteAccessState => ({ allowedBy: [] }), { name: 'innki.note-access', version: 1 }),
);

export function useNoteAccess(): boolean {
  const owner = ownerOf(useRepositories());
  return useNoteAccessStore(({ allowedBy }) => allowedBy.includes(owner));
}

export function hasNoteAccess(): boolean {
  return useNoteAccessStore.getState().allowedBy.includes(ownerOf(getRepositories()));
}

export function setNoteAccess(isAllowed: boolean): void {
  const owner = ownerOf(getRepositories());
  useNoteAccessStore.setState(({ allowedBy }) => {
    const others = allowedBy.filter((id) => id !== owner);
    return { allowedBy: isAllowed ? [...others, owner] : others };
  });
}

function ownerOf({ accountId }: Repositories): string {
  return accountId ?? GUEST;
}
