import { readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';
import { otherOpenPages } from './lib/openPages';
import { PAGE_ID } from './lib/pageId';

export type NoteKind = 'unsaved' | 'question';

export interface DeviceNote {
  kind: NoteKind;
  documentId: string;

  owner: string | null | undefined;

  page?: string;
  value: unknown;

  key: string;
  text: string;
}

const KEY = /^innki\.(unsaved|question)\.([^.]+)(?:\.(.+))?$/;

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

export async function listLeftNotes(): Promise<DeviceNote[]> {
  const openPages = await otherOpenPages();
  return listNotes('unsaved').filter(({ page }) => page === undefined || !openPages.has(page));
}

export function forgetNote({ key, text }: DeviceNote): void {
  if (readStorage(key) === text) removeStorage(key);
}

export function forgetNotesAbout(documentId: string, owner: string | null): void {
  listNotes()
    .filter((note) => note.documentId === documentId && canBelongTo(note, owner))
    .forEach(forgetNote);
}

export function canBelongTo(note: DeviceNote, owner: string | null): boolean {
  return note.owner === owner || note.owner === undefined;
}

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
    return [];
  }
}
