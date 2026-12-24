/**
 * Deals with the notes that closed pages have left in this browser (see deviceNotes.ts). They are saved
 * as soon as their owner is back, not only when the document is opened, so that nothing waits here for
 * long. Once an account is signed out, nobody else may read its notes, so they have to go.
 */
import { supabase } from '@/features/auth';
import { createEmptyScene } from '@/features/canvas/model/types';
import {
  canBelongTo,
  forgetNote,
  getRepositories,
  listLeftNotes,
  listNotes,
  loadDocumentOnDevice,
  openForReading,
  PersistenceError,
  type DeviceNote,
  type Repositories,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { documentTitle } from '../state/libraryStore';
import { DocumentSession } from './DocumentSession';
import { offerUnsavedWork, type Leftover } from './leftovers';
import { reportConflicts } from './saveFailure';
import { contentOfChanges, joinChanges, readChanges } from './unsavedChanges';

/**
 * Applies the notes to their documents and saves these, without opening them on screen. Documents that
 * are open or about to open do that themselves. Returns the ids of the documents for which it failed;
 * their notes stay.
 */
export async function saveLeftNotes(isOpen: (documentId: string) => boolean): Promise<string[]> {
  // Not the active ones: they would forget which version an open editor has seen.
  const repositories = openForReading();
  const owner = repositories.accountId ?? null;
  const notes = (await listLeftNotes()).filter((note) => canBelongTo(note, owner));
  const ids = [...new Set(notes.map(({ documentId }) => documentId))].filter((id) => !isOpen(id));
  const isSaved = await Promise.all(ids.map((id) => saveNotesAbout(id, repositories)));
  return ids.filter((_, index) => !isSaved[index]);
}

async function saveNotesAbout(documentId: string, repositories: Repositories): Promise<boolean> {
  let session: DocumentSession;
  try {
    session = await DocumentSession.load(documentId, repositories, () => {});
  } catch (error) {
    if (!(error instanceof PersistenceError) || error.code !== 'not-found') return false;
    // The document was deleted elsewhere, but not by someone who knew of these changes.
    if (isActive(repositories)) {
      const left = takeNotes(repositories, (note) => note.documentId === documentId);
      offerUnsavedWork(left.map((leftover) => ({ ...leftover, changes: null })));
    }
    return true;
  }
  if (session.conflictCount > 0) reportConflicts(session);
  const isSaved = (await session.flush()) || !session.hasUnsavedWork();
  session.dispose();
  return isSaved;
}

/** Takes the notes of a signed-out account out of the browser. What they contain can still be kept. */
export function takeNotesOfAccount(repositories: Repositories): Leftover[] {
  return takeNotes(repositories, () => true);
}

/** Removes notes, and returns what they contain per document. */
function takeNotes(
  { accountId, assets }: Repositories,
  isWanted: (note: DeviceNote) => boolean,
): Leftover[] {
  const owner = accountId ?? null;
  const taken = listNotes().filter((note) => note.owner === owner && isWanted(note));
  taken.forEach(forgetNote);

  const unsaved = taken.filter(({ kind }) => kind === 'unsaved');
  return [...new Set(unsaved.map(({ documentId }) => documentId))].flatMap((id) => {
    const notes = unsaved.filter(({ documentId }) => documentId === id);
    const changes = joinChanges(notes.flatMap(({ value }) => readChanges(value) ?? []));
    const content = contentOfChanges(changes, createEmptyScene());
    if (content.scene.order.length === 0 && content.thread.length === 0) return [];
    const document = { id, title: documentTitle(id), kind: 'draft' as const };
    return [{ document, content, owner, assets, changes }];
  });
}

/** Removes the notes of accounts that are not signed in here any more. */
export async function forgetNotesOfOthers(active: Repositories): Promise<void> {
  const foreign: DeviceNote[] = [];
  for (const note of listNotes()) if (await isForeign(note, active)) foreign.push(note);
  if (foreign.length === 0) return;
  if (active.mode === 'local' && (await canAccountComeBack())) return;
  if (!isActive(active)) return;
  foreign.forEach(forgetNote);
  if (foreign.some(({ kind }) => kind === 'unsaved')) {
    toast.info('Unsaved changes of an account were removed from this browser', {
      description: 'The account is not signed in here any more.',
      duration: 12_000,
    });
  }
}

async function isForeign(note: DeviceNote, active: Repositories): Promise<boolean> {
  if (note.owner !== undefined) return note.owner !== null && note.owner !== active.accountId;
  // An old note does not say whose it is. It belongs to whoever has the document.
  const isKnown = (loading: Promise<unknown>) =>
    loading.then(
      () => true,
      (error: unknown) => !(error instanceof PersistenceError && error.code === 'not-found'),
    );
  return (
    !(await isKnown(openForReading().workspace.loadContent(note.documentId))) &&
    !(await isKnown(loadDocumentOnDevice(note.documentId)))
  );
}

/** Whether an account is signed in here that could just not be reached, for example without a network. */
async function canAccountComeBack(): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.auth.getSession();
  return data.session !== null || error !== null;
}

/** Whether the user has not signed in or out since the repositories were opened. */
function isActive({ mode, accountId }: Repositories): boolean {
  const active = getRepositories();
  return active.mode === mode && active.accountId === accountId;
}
