/**
 * The notes that the user has added to a conversation. They go along with all of its questions until the
 * user removes them.
 */
import { letUserChoose, otherNotes, type OtherNote } from '../run/noteLibrary';
import {
  getSession,
  updateSession,
  useAssistantStore,
  useSession,
  type AssistantSession,
} from './assistantStore';

export const MAX_CHOSEN_NOTES = 3;

/** Shared, so that subscribers get a stable value. */
const NO_NOTES: readonly OtherNote[] = [];

/** Those of the open conversation. */
export function useChosenNotes(documentId: string): readonly OtherNote[] {
  return useSession(documentId, notesOf);
}

export function chosenNotes(documentId: string): readonly OtherNote[] {
  return notesOf(getSession(documentId));
}

/** Lets the user add another note, and resolves to it, or to null when they did not. */
export async function addNote(documentId: string): Promise<OtherNote | null> {
  const chosen = new Set(chosenNotes(documentId).map(({ id }) => id));
  const note = await letUserChoose(otherNotes(documentId).filter(({ id }) => !chosen.has(id)));
  if (note) setNotes(documentId, [...chosenNotes(documentId), note]);
  return note;
}

export function removeNote(documentId: string, noteId: string): void {
  setNotes(
    documentId,
    chosenNotes(documentId).filter(({ id }) => id !== noteId),
  );
}

/** Takes a note out of all conversations, because it is gone. */
export function forgetChosenNote(noteId: string): void {
  for (const [documentId, { notes }] of Object.entries(useAssistantStore.getState().sessions)) {
    const isChosen = Object.values(notes).some((chosen) => chosen.some(({ id }) => id === noteId));
    if (!isChosen) continue;
    const remaining = Object.entries(notes).map(([threadId, chosen]) => [
      threadId,
      chosen.filter(({ id }) => id !== noteId),
    ]);
    updateSession(documentId, { notes: Object.fromEntries(remaining) });
  }
}

function notesOf({ notes, threadId }: AssistantSession): readonly OtherNote[] {
  return notes[threadId] ?? NO_NOTES;
}

function setNotes(documentId: string, chosen: readonly OtherNote[]): void {
  const { notes, threadId } = getSession(documentId);
  updateSession(documentId, { notes: { ...notes, [threadId]: chosen } });
}
