import { letUserChoose, otherNotes, type OtherNote } from '../run/runBridge';
import {
  getSession,
  updateSession,
  useAssistantStore,
  useSession,
  type AssistantSession,
} from './assistantStore';

export const MAX_CHOSEN_NOTES = 3;

const NO_NOTES: readonly OtherNote[] = [];

export function useChosenNotes(documentId: string): readonly OtherNote[] {
  return useSession(documentId, notesOf);
}

export function chosenNotes(documentId: string): readonly OtherNote[] {
  return notesOf(getSession(documentId));
}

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
