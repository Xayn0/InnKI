/**
 * Notes about documents that stay in this browser: what a page could not save before it closed, and
 * questions to the assistant without an answer. They are in localStorage, because a closing page can
 * still write there.
 *
 * Every note says whose document it is about. Once that account is signed out here, its notes have to
 * go, see features/workspace/sessions/leftNotes.ts.
 */
import { readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';
import { otherOpenPages } from './lib/openPages';
import { PAGE_ID } from './lib/pageId';

export type NoteKind = 'unsaved' | 'question';

export interface DeviceNote {
  kind: NoteKind;
  documentId: string;
  /** The id of the account, or null for a guest. Notes from before this was noted have none. */
  owner: string | null | undefined;
  /** The page that wrote it. Only notes of what is unsaved say so, and old ones do not. */
  page?: string;
  value: unknown;
  /** Where the note is, and its text when it was read. */
  key: string;
  text: string;
}

const KEY = /^innki\.(unsaved|question)\.([^.]+)(?:\.(.+))?$/;

/** Returns null when the browser has no room for the note. */
export function writeNote(
  kind: NoteKind,
  documentId: string,
  owner: string | null,
  value: unknown,
): DeviceNote | null {
  const key = keyOf(kind, documentId);
  const text = JSON.stringify({ owner, value });
  writeStorage(key, text);
  if (readStorage(key) !== text) return null;
  return { kind, documentId, owner, page: PAGE_ID, value, key, text };
}

export function listNotes(kind?: NoteKind): DeviceNote[] {
  return storedKeys()
    .flatMap((key) => readNote(key) ?? [])
    .filter((note) => kind === undefined || note.kind === kind);
}

/** What closed pages have not saved. An open page saves its notes itself, later than others see them. */
export async function listLeftNotes(): Promise<DeviceNote[]> {
  const openPages = await otherOpenPages();
  return listNotes('unsaved').filter(({ page }) => page === undefined || !openPages.has(page));
}

/** Leaves the note alone if another window has written a new one in the meantime. */
export function forgetNote({ key, text }: DeviceNote): void {
  if (readStorage(key) === text) removeStorage(key);
}

/** For a document that its owner does not want any more. */
export function forgetNotesAbout(documentId: string, owner: string | null): void {
  listNotes()
    .filter((note) => note.documentId === documentId && canBelongTo(note, owner))
    .forEach(forgetNote);
}

/** Also true for a note that does not say whose it is, if `owner` turns out to have its document. */
export function canBelongTo(note: DeviceNote, owner: string | null): boolean {
  return note.owner === owner || note.owner === undefined;
}

/** Each page has its own note of what is unsaved, or two windows would overwrite each other's. */
function keyOf(kind: NoteKind, documentId: string): string {
  const key = `innki.${kind}.${documentId}`;
  return kind === 'unsaved' ? `${key}.${PAGE_ID}` : key;
}

function readNote(key: string): DeviceNote | null {
  const [, kind, documentId, page] = KEY.exec(key) ?? [];
  const text = readStorage(key);
  if (!kind || !documentId || text === null) return null;
  return { kind: kind as NoteKind, documentId, page, ...parse(text), key, text };
}

/** Before notes said whose they are, the value was all there was. */
function parse(text: string): Pick<DeviceNote, 'owner' | 'value'> {
  try {
    const parsed = JSON.parse(text) as { owner?: string | null; value?: unknown } | null;
    if (parsed?.owner !== undefined) return { owner: parsed.owner, value: parsed.value };
    return { owner: undefined, value: parsed };
  } catch {
    return { owner: undefined, value: null };
  }
}

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage);
  } catch {
    // The browser blocks the storage.
    return [];
  }
}
