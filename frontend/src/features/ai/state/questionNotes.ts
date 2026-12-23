/**
 * Keeps the user's own words over a reload: text that is not sent yet, and questions whose answer is
 * still missing. Neither belongs to the saved conversation, so they are noted down in this browser and
 * come back in the text field.
 */
import { forgetNote, getRepositories, listNotes, writeNote } from '@/services/persistence';

/** What was noted last per document, because the thread changes with every word of an answer. */
const noted = new Map<string, string>();

/** Call it whenever the text can have changed. An empty text means that there is nothing to keep. */
export function noteQuestion(documentId: string, text: string): void {
  if (text === (noted.get(documentId) ?? '')) return;
  noted.set(documentId, text);
  if (text) writeNote('question', documentId, currentOwner(), text);
  else notesAbout(documentId).forEach(forgetNote);
}

/** The text that an earlier page has noted, or an empty one. */
export function readNotedQuestion(documentId: string): string {
  const [note] = notesAbout(documentId);
  if (!note || typeof note.value !== 'string') return '';
  noted.set(documentId, note.value);
  return note.value;
}

function notesAbout(documentId: string) {
  const owner = currentOwner();
  return listNotes('question').filter(
    (note) => note.documentId === documentId && note.owner === owner,
  );
}

function currentOwner(): string | null {
  return getRepositories().accountId ?? null;
}
