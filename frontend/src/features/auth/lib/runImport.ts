/** Imports local documents in the background and reports the outcome in a toast. */
import { importDocumentsFromDevice, PersistenceError } from '@/services/persistence';
import { toast } from '@/shared/ui';

const TOAST_ID = 'import-local-documents';

export async function runImport(): Promise<void> {
  toast.info('Importing documents…', { id: TOAST_ID, duration: Infinity });
  try {
    const { imported, failed } = await importDocumentsFromDevice((done, total) => {
      const message = `Importing documents… ${done} of ${total}`;
      toast.info(message, { id: TOAST_ID, duration: Infinity });
    });
    const [firstFailure] = failed;
    if (!firstFailure) {
      toast.success(`Imported ${countDocuments(imported)}`, { id: TOAST_ID });
      return;
    }
    const subject = failed.length === 1 ? `“${firstFailure.title}”` : countDocuments(failed.length);
    reportFailure(`${subject} could not be imported`, firstFailure.error);
  } catch (error) {
    reportFailure('Your documents could not be imported', error);
  }
}

function reportFailure(message: string, error: unknown): void {
  const reason = error instanceof PersistenceError ? `${error.message} ` : '';
  toast.error(message, {
    id: TOAST_ID,
    description: `${reason}Everything that was not imported is still saved on this device.`,
    duration: Infinity,
    action: { label: 'Try again', onClick: () => void runImport() },
  });
}

export function countDocuments(count: number): string {
  return count === 1 ? '1 document' : `${count} documents`;
}
