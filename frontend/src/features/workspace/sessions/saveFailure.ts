/**
 * Tells the user when a document cannot be saved, and stops telling them once it is. Also tells them
 * when a part of a stored document cannot be read, or is there twice.
 */
import { toast } from '@/shared/ui';
import { errorMessage } from '../lib/errorMessage';
import { documentTitle } from '../state/libraryStore';
import type { DocumentSession } from './DocumentSession';

/** Documents with a failure already reported. Retries that fail again stay quiet. */
const reported = new Set<string>();

export function reportSaveFailure(session: DocumentSession, error: unknown): void {
  const { documentId } = session;
  if (reported.has(documentId)) return;
  reported.add(documentId);
  toast.error(`“${documentTitle(documentId)}” is not saved`, {
    id: toastId(documentId),
    description: `${errorMessage(error, 'Saving failed.')} InnKI keeps trying while this page is open.`,
    duration: Infinity,
    action: { label: 'Try now', onClick: () => void retry(session) },
  });
}

export function dismissSaveFailure(documentId: string): void {
  if (reported.delete(documentId)) toast.dismiss(toastId(documentId));
}

export function reportDamage({ documentId, damagedCount }: DocumentSession): void {
  const what = damagedCount === 1 ? 'One item' : `${damagedCount} items`;
  toast.info(`${what} in “${documentTitle(documentId)}” could not be read`, {
    description: 'Everything else is here. What is damaged is removed with your next change.',
    duration: Infinity,
  });
}

export function reportConflicts({ documentId, conflictCount }: DocumentSession): void {
  const what = conflictCount === 1 ? 'One item' : `${conflictCount} items`;
  toast.info(`${what} in “${documentTitle(documentId)}” changed in two places`, {
    id: `conflicts-${documentId}`,
    description:
      'Both versions are there, one below the other. Delete the one that you do not need.',
    duration: Infinity,
  });
}

async function retry(session: DocumentSession): Promise<void> {
  // Forget the report, so that another failure answers the tap with a new message.
  reported.delete(session.documentId);
  const title = documentTitle(session.documentId);
  if (await session.flush()) toast.success(`“${title}” is saved`);
}

function toastId(documentId: string): string {
  return `save-${documentId}`;
}
