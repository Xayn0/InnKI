/**
 * The other documents of the user, which a question can use. Documents belong to the workspace, so it
 * supplies the list and the dialog to choose one (dependency inversion), once when the app starts.
 */
import type { DocumentKind } from '@/services/persistence';

export interface OtherNote {
  id: string;
  title: string;
  kind: DocumentKind;
  /** The names of the folders it is in, from the top level down. Empty for the top level. */
  folder: string;
}

export interface NoteLibrary {
  /** All documents, the latest ones first. */
  list(): OtherNote[];
  /** Lets the user choose one of `notes`. Resolves to null when they do not want any. */
  choose(notes: readonly OtherNote[]): Promise<OtherNote | null>;
}

let library: NoteLibrary | null = null;
let isChoosing = false;

export function setNoteLibrary(supplied: NoteLibrary): void {
  library = supplied;
}

/** Everything except the document that the question is about. */
export function otherNotes(documentId: string): OtherNote[] {
  return library?.list().filter(({ id }) => id !== documentId) ?? [];
}

/** Afterwards, the focus is back where it was, for example in the middle of a question. */
export async function letUserChoose(notes: readonly OtherNote[]): Promise<OtherNote | null> {
  const focused = document.activeElement;
  isChoosing = true;
  try {
    return (await library?.choose(notes)) ?? null;
  } finally {
    isChoosing = false;
    if (focused instanceof HTMLElement) focused.focus();
  }
}

/** Whether the dialog is open. It takes the focus, but what it was opened from should stay. */
export function isUserChoosing(): boolean {
  return isChoosing;
}
