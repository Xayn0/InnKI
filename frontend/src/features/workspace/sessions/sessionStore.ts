/**
 * The open document sessions, one per document. Panes ask for a session with `openSession`; it
 * ends once no tab shows the document any more and its last changes are saved.
 */
import { create } from 'zustand';
import { forgetDocument } from '@/features/ai';
import { getRepositories, PersistenceError, type DocumentMeta } from '@/services/persistence';
import { openDocumentIds } from '../model/editorLayout';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import type { SaveStatus } from './Autosave';
import { offerDeletedDocument } from './deletedDocument';
import { DocumentSession } from './DocumentSession';
import { dismissSaveFailure, reportDamage, reportSaveFailure } from './saveFailure';
import { forgetUnsavedChanges } from './unsavedChanges';

export type SessionEntry =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; session: DocumentSession; saveStatus: SaveStatus };

interface SessionState {
  entries: Record<string, SessionEntry>;
}

export const useSessionStore = create<SessionState>(() => ({ entries: {} }));

/** Loads the document unless it is already open or loading. Loading again after a failure works. */
export function openSession(documentId: string): void {
  const existing = getEntry(documentId);
  if (existing && existing.status !== 'failed') return;

  const loading: SessionEntry = { status: 'loading' };
  setEntry(documentId, loading);
  DocumentSession.load(documentId, getRepositories(), (status, error) =>
    updateSaveStatus(documentId, status, error),
  ).then(
    (session) => {
      // The tab was closed, or everything was reset, while the document was loading.
      if (getEntry(documentId) !== loading) return session.dispose();
      setEntry(documentId, { status: 'ready', session, saveStatus: 'saved' });
      if (session.damagedCount > 0) reportDamage(session);
    },
    (error: unknown) => {
      if (getEntry(documentId) === loading) setEntry(documentId, { status: 'failed', error });
    },
  );
}

/**
 * Ends the sessions of documents that no tab shows. One with unsaved changes stays until they are
 * saved, so closing a tab while offline loses nothing and reopening it continues where it was.
 */
export function endUnusedSessions(): void {
  const open = openDocumentIds(useEditorStore.getState().layout);
  for (const [documentId, entry] of Object.entries(useSessionStore.getState().entries)) {
    if (!open.has(documentId)) void endSession(documentId, entry);
  }
}

/** Drops everything about a document without saving, e.g. because it was deleted. */
export function discardSession(documentId: string): void {
  const entry = getEntry(documentId);
  if (entry?.status === 'ready') {
    entry.session.dispose();
    forgetUnsavedChanges(documentId);
  }
  forgetDocument(documentId);
  removeEntry(documentId);
  dismissSaveFailure(documentId);
}

/**
 * Closes a document that was deleted in another window or on another device. Saving it would fail
 * forever, so what is on screen is offered as a new draft instead.
 */
export function closeDeletedDocument(document: DocumentMeta): void {
  const content = getSession(document.id)?.getContent();
  discardSession(document.id);
  useLibraryStore.getState().forget(document.id);
  const remaining = useLibraryStore.getState().documents.map(({ id }) => id);
  useEditorStore.getState().retain(new Set(remaining));
  offerDeletedDocument(document, content);
}

/** Saves all open documents now and returns the sessions for which that failed. */
export async function flushSessions(): Promise<DocumentSession[]> {
  const sessions = readySessions();
  const saved = await Promise.all(sessions.map((session) => session.flush()));
  return sessions.filter((_, index) => !saved[index]);
}

/**
 * Saves all open documents, for when the page is hidden or closes. A closing page may cut the saves
 * off, so what is not saved yet is noted down first.
 */
export function saveBeforeLeaving(): void {
  for (const session of readySessions()) session.noteUnsaved();
  void flushSessions();
}

export function discardAllSessions(): void {
  for (const documentId of Object.keys(useSessionStore.getState().entries)) {
    discardSession(documentId);
  }
}

/** The worst save status of all open documents, for a summary of the whole workspace. */
export function selectOverallSaveStatus({ entries }: SessionState): SaveStatus {
  const statuses = Object.values(entries).map((entry) =>
    entry.status === 'ready' ? entry.saveStatus : 'saved',
  );
  return (
    (['failed', 'saving', 'unsaved'] as const).find((status) => statuses.includes(status)) ??
    'saved'
  );
}

async function endSession(documentId: string, entry: SessionEntry): Promise<void> {
  if (entry.status !== 'ready') return removeEntry(documentId);

  const saved = await entry.session.flush();
  // The document may have been reopened while it was being saved.
  const isOpen = openDocumentIds(useEditorStore.getState().layout).has(documentId);
  if (!saved || isOpen || getSession(documentId) !== entry.session) return;
  entry.session.dispose();
  removeEntry(documentId);
}

function updateSaveStatus(documentId: string, saveStatus: SaveStatus, error: unknown): void {
  const entry = getEntry(documentId);
  if (entry?.status !== 'ready') return;
  if (error instanceof PersistenceError && error.code === 'not-found') {
    const document = useLibraryStore.getState().documents.find(({ id }) => id === documentId);
    if (document) closeDeletedDocument(document);
    else discardSession(documentId);
    return;
  }
  setEntry(documentId, { ...entry, saveStatus });

  // Not at the first change: the list of documents would then be rendered while the pen is moving.
  if (saveStatus === 'saving') useLibraryStore.getState().noteEdit(documentId);
  if (saveStatus === 'failed') reportSaveFailure(entry.session, error);
  if (saveStatus === 'saved') {
    dismissSaveFailure(documentId);
    // A closed document whose save had failed can be released now.
    endUnusedSessions();
  }
}

function readySessions(): DocumentSession[] {
  return Object.values(useSessionStore.getState().entries).flatMap((entry) =>
    entry.status === 'ready' ? [entry.session] : [],
  );
}

function getEntry(documentId: string): SessionEntry | undefined {
  return useSessionStore.getState().entries[documentId];
}

function getSession(documentId: string): DocumentSession | null {
  const entry = getEntry(documentId);
  return entry?.status === 'ready' ? entry.session : null;
}

function setEntry(documentId: string, entry: SessionEntry): void {
  useSessionStore.setState(({ entries }) => ({ entries: { ...entries, [documentId]: entry } }));
}

function removeEntry(documentId: string): void {
  useSessionStore.setState(({ entries }) => {
    const { [documentId]: _removed, ...rest } = entries;
    return { entries: rest };
  });
}
