/**
 * The open document sessions, one per document. Panes ask for a session with `openSession`; it
 * ends once no tab shows the document any more and its last changes are saved.
 */
import { create } from 'zustand';
import { forgetDocument } from '@/features/ai';
import type { SceneData, SceneStore } from '@/features/canvas';
import {
  forgetNotesAbout,
  getRepositories,
  PersistenceError,
  unfinishedWork,
  type DocumentMeta,
} from '@/services/persistence';
import { openDocumentIds } from '../model/editorLayout';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import type { SaveStatus } from './Autosave';
import { DocumentSession } from './DocumentSession';
import { saveLeftNotes } from './leftNotes';
import { offerDeletedDocuments, type Leftover } from './leftovers';
import { askOtherWindowsToSave } from './otherWindows';
import {
  dismissSaveFailure,
  reportConflicts,
  reportDamage,
  reportSaveFailure,
} from './saveFailure';

export type SessionEntry =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; session: DocumentSession; saveStatus: SaveStatus };

interface SessionState {
  entries: Record<string, SessionEntry>;
}

const MAX_RECENT_UNDO = 6;
const recentUndo = new Map<string, { sceneStore: SceneStore; savedScene: SceneData }>();

function undoCacheKey(documentId: string, accountId?: string): string {
  return `${accountId ?? 'guest'}:${documentId}`;
}

function rememberUndo(session: DocumentSession): void {
  const { canUndo, canRedo, scene } = session.scene.getState();
  if (!canUndo && !canRedo) return;
  const key = undoCacheKey(session.documentId, session.repositories.accountId);
  recentUndo.delete(key);
  recentUndo.set(key, { sceneStore: session.scene, savedScene: scene });
  if (recentUndo.size > MAX_RECENT_UNDO) {
    const oldest = recentUndo.keys().next().value;
    if (oldest !== undefined) recentUndo.delete(oldest);
  }
}

export const useSessionStore = create<SessionState>(() => ({ entries: {} }));

/** Loads the document unless it is already open or loading. Loading again after a failure works. */
export function openSession(documentId: string): void {
  const existing = getEntry(documentId);
  if (existing && existing.status !== 'failed') return;

  const repositories = getRepositories();
  const cachedKey = undoCacheKey(documentId, repositories.accountId);
  const cached = recentUndo.get(cachedKey);
  recentUndo.delete(cachedKey);

  const loading: SessionEntry = { status: 'loading' };
  setEntry(documentId, loading);
  DocumentSession.load(
    documentId,
    repositories,
    (status, error) => updateSaveStatus(documentId, status, error),
    cached,
  ).then(
    (session) => {
      // The tab was closed, or everything was reset, while the document was loading.
      if (getEntry(documentId) !== loading) return session.dispose();
      setEntry(documentId, { status: 'ready', session, saveStatus: 'saved' });
      if (session.damagedCount > 0) reportDamage(session);
      if (session.conflictCount > 0) reportConflicts(session);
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

/** Drops everything about a document without saving, because it was deleted. */
export function discardSession(documentId: string): void {
  recentUndo.delete(undoCacheKey(documentId, getRepositories().accountId));
  dropSession(documentId);
  forgetNotesAbout(documentId, getRepositories().accountId ?? null);
}

function dropSession(documentId: string): void {
  getSession(documentId)?.dispose();
  forgetDocument(documentId);
  removeEntry(documentId);
  dismissSaveFailure(documentId);
}

/**
 * Closes documents that were deleted in another window or on another device. Saving them would fail
 * forever, so what is on screen is offered as new drafts instead.
 */
export function closeDeletedDocuments(deleted: DocumentMeta[]): void {
  const leftovers = deleted.flatMap((document) => {
    const session = getSession(document.id);
    return session ? { ...leftoverOf(session), document, changes: null } : [];
  });
  for (const { id } of deleted) {
    discardSession(id);
    useLibraryStore.getState().forget(id);
  }
  const remaining = useLibraryStore.getState().documents.map(({ id }) => id);
  useEditorStore.getState().retain(new Set(remaining));
  offerDeletedDocuments(deleted, leftovers);
}

/**
 * Saves everything that is not saved yet, in all windows of this browser, and returns the ids of the
 * documents for which that failed. Call it before the user signs out or leaves the page.
 */
export async function flushSessions(): Promise<string[]> {
  const unsaved = await Promise.all([
    saveOpenSessions().then((sessions) => sessions.map(({ documentId }) => documentId)),
    saveNotesOfClosedPages(),
    askOtherWindowsToSave(),
  ]);
  return [...new Set(unsaved.flat())];
}

/** An open document saves its notes itself. Doing both would bring back what the user undoes now. */
export function saveNotesOfClosedPages(): Promise<string[]> {
  return saveLeftNotes((documentId) => getSession(documentId) !== null);
}

/** Saves the documents of this window now, and returns the sessions that still have unsaved work. */
export async function saveOpenSessions(): Promise<DocumentSession[]> {
  const sessions = readySessions();
  const saved = await Promise.all(sessions.map((session) => session.flush()));
  return sessions.filter((session, index) => !saved[index] && session.hasUnsavedWork());
}

/**
 * Saves all open documents, for when the page is hidden or closes. A closing page may cut the saves
 * off, so what is not saved yet is noted down first.
 */
export function saveBeforeLeaving(): void {
  for (const session of readySessions()) session.noteUnsaved();
  void saveOpenSessions();
}

/** Saves and ends all sessions, because the user signs in or out. Returns what could not be saved. */
export async function leaveSessions(): Promise<Leftover[]> {
  recentUndo.clear();
  const leftovers = (await saveOpenSessions()).map(leftoverOf);
  for (const documentId of Object.keys(useSessionStore.getState().entries)) dropSession(documentId);
  return leftovers;
}

function leftoverOf(session: DocumentSession): Leftover {
  const { documentId, repositories } = session;
  const { documents } = useLibraryStore.getState();
  return {
    document: documents.find(({ id }) => id === documentId) ?? {
      id: documentId,
      title: 'Untitled',
      kind: 'draft',
    },
    content: session.getContent(),
    owner: repositories.accountId ?? null,
    assets: repositories.assets,
    changes: session.describeUnsaved(),
  };
}

/** Whether the page can close without losing anything, as far as its own documents are concerned. */
export function isEverythingSaved(): boolean {
  const state = useSessionStore.getState();
  const isReceiving = readySessions().some((session) => session.isReceiving());
  return selectOverallSaveStatus(state) === 'saved' && !isReceiving;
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
  const answer = unfinishedWork(documentId);
  if (answer) {
    // The assistant is still writing. Its answer has to be saved, too.
    await answer;
    return endUnusedSessions();
  }
  // The document may have been reopened while it was being saved.
  const isOpen = openDocumentIds(useEditorStore.getState().layout).has(documentId);
  if (!saved || isOpen || getSession(documentId) !== entry.session) return;
  rememberUndo(entry.session);
  entry.session.dispose();
  removeEntry(documentId);
}

function updateSaveStatus(documentId: string, saveStatus: SaveStatus, error: unknown): void {
  const entry = getEntry(documentId);
  if (entry?.status !== 'ready') return;
  // Without its account, every document looks deleted. The workspace is about to change anyway.
  if (entry.session.repositories.workspace !== getRepositories().workspace) return;
  if (error instanceof PersistenceError && error.code === 'not-found') {
    const document = useLibraryStore.getState().documents.find(({ id }) => id === documentId);
    if (document) closeDeletedDocuments([document]);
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

/** Returns the open session if it is already loaded. */
export function getReadySession(documentId: string): DocumentSession | null {
  return getSession(documentId);
}

/** Opens the document session if needed and resolves once it is ready, or rejects if loading fails. */
export function ensureSession(documentId: string): Promise<DocumentSession> {
  const ready = getSession(documentId);
  if (ready) return Promise.resolve(ready);
  openSession(documentId);
  return new Promise((resolve, reject) => {
    const check = () => {
      const entry = getEntry(documentId);
      if (entry?.status === 'ready') {
        unsubscribe();
        resolve(entry.session);
      } else if (entry?.status === 'failed') {
        unsubscribe();
        reject(entry.error);
      } else if (entry === undefined) {
        unsubscribe();
        reject(new Error('The document could not be opened.'));
      }
    };
    const unsubscribe = useSessionStore.subscribe(check);
    check();
  });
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
