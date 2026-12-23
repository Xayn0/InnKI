/**
 * The conversations of a document. There can be several; one of them is open.
 *
 * CONTRACT STUB for the thread list in the panel: the owner of features/ai/state replaces the bodies.
 */

export interface ThreadSummary {
  id: string;
  /** The first question, shortened. "New conversation" while there is none. */
  title: string;
  /** ISO 8601, of the last message. */
  updatedAt: string;
  isRunning: boolean;
}

export interface DocumentThreads {
  /** Most recent first. An empty conversation is not listed. */
  threads: ThreadSummary[];
  activeId: string | null;
}

const NONE: DocumentThreads = { threads: [], activeId: null };

/** stub */
export function useThreads(_documentId: string): DocumentThreads {
  return NONE;
}

/** stub: shows an earlier conversation in the panel. New questions continue it. */
export function openThread(_documentId: string, _threadId: string): void {}

/** stub */
export function deleteThread(_documentId: string, _threadId: string): void {}
