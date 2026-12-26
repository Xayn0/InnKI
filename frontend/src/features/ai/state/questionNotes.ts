import { forgetNote, getRepositories, listNotes, writeNote } from '@/services/persistence';

const noted = new Map<string, string>();

export function noteQuestion(documentId: string, text: string): void {
  if (text === (noted.get(documentId) ?? '')) return;
  noted.set(documentId, text);
  if (text) writeNote('question', documentId, currentOwner(), text);
  else notesAbout(documentId).forEach(forgetNote);
}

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
