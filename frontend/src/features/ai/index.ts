/**
 * Public API of the AI assistant feature. See ARCHITECTURE.md §3.3.
 *
 * CONTRACT STUB: replaced by the AI-frontend owner.
 */
import type { ReactNode } from 'react';
import type { StoredChatMessage } from '@/services/persistence/types';

export type * from './protocol';

export interface AssistantPanelProps {
  /** The document the assistant works on (the focused editor's document), or null if none. */
  documentId: string | null;
  documentTitle: string;
  onClose?: () => void;
}

/** stub */
export function AssistantPanel(_props: AssistantPanelProps): ReactNode {
  return null;
}

/** stub: the accept / reject pill shown next to a pending proposal on the canvas. */
export function ProposalActions(_props: { documentId: string; proposalId: string }): ReactNode {
  return null;
}

/** stub: small prompt box shown next to a lasso selection ("Ask AI about this"). */
export function InlineAskPopover(_props: {
  documentId: string;
  anchor: DOMRect;
  onClose: () => void;
}): ReactNode {
  return null;
}

/** stub: the "AI" section of the settings dialog (model, auto-accept, connect your own provider). */
export function AssistantSettings(): ReactNode {
  return null;
}

/**
 * stub: call once on app boot. If the URL carries an OpenRouter OAuth `code` (returning from
 * "Connect OpenRouter"), exchanges it for the user's key, stores it safely and cleans the URL.
 */
export async function completeOpenRouterConnection(): Promise<void> {}

/* Thread persistence hooks used by workspace document sessions. */

/** stub: load a document's persisted thread into the assistant. */
export function hydrateThread(_documentId: string, _messages: StoredChatMessage[]): void {}

/** stub */
export function getThread(_documentId: string): StoredChatMessage[] {
  return [];
}

/** stub: notified whenever the document's thread changes (for autosave). */
export function subscribeToThread(
  _documentId: string,
  _listener: (messages: StoredChatMessage[]) => void,
): () => void {
  return () => {};
}
