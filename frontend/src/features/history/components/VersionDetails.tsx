/** A picture of one version, and what can be done with it. Mount it with the id of the version as key. */
import { Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { getRepositories, type DocumentVersion } from '@/services/persistence';
import { Button, toast } from '@/shared/ui';
import { formatFullTime } from '../model/formatTime';
import { historyErrorMessage } from '../model/loadState';
import { useLoaded } from '../state/useLoaded';
import { ConfirmInPlace } from './ConfirmInPlace';
import { Loaded } from './Loaded';
import { VersionPreview } from './VersionPreview';

interface VersionDetailsProps {
  versionId: string;
  onRestore: (version: DocumentVersion) => Promise<void>;
  onOpenAsNewDraft: (version: DocumentVersion) => Promise<void>;
  onDeleted: () => void;
  onClose: () => void;
}

export function VersionDetails({
  versionId,
  onRestore,
  onOpenAsNewDraft,
  onDeleted,
  onClose,
}: VersionDetailsProps) {
  const loadVersion = useCallback(
    () => getRepositories().history.loadVersion(versionId),
    [versionId],
  );
  const { state, reload } = useLoaded(loadVersion);
  const version = state.status === 'ready' ? state.value : null;
  const [running, setRunning] = useState<'restore' | 'copy' | 'delete' | null>(null);

  const run = async (name: typeof running, failure: string, action: () => Promise<void>) => {
    setRunning(name);
    try {
      await action();
    } catch (error) {
      toast.error(failure, { description: historyErrorMessage(error) });
    } finally {
      setRunning(null);
    }
  };

  const restore = (chosen: DocumentVersion) =>
    void run('restore', 'Could not restore this version', async () => {
      await onRestore(chosen);
      onClose();
    });
  const copy = (chosen: DocumentVersion) =>
    void run('copy', 'Could not open as a new draft', async () => {
      await onOpenAsNewDraft(chosen);
      onClose();
    });
  const remove = () =>
    void run('delete', 'Could not delete version', async () => {
      await getRepositories().history.deleteVersion(versionId);
      onDeleted();
    });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <Loaded
        state={state}
        loadingLabel="Loading version"
        failureTitle="This version could not be loaded"
        onRetry={reload}
      >
        {({ scene, savedAt }) => (
          <VersionPreview scene={scene} versionLabel={formatFullTime(savedAt)} />
        )}
      </Loaded>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
        <div className="flex items-center gap-1.5">
          <ConfirmInPlace
            confirmLabel="Delete version"
            isRunning={running === 'delete'}
            isDisabled={running !== null}
            onConfirm={remove}
          >
            {(ask) => (
              <Button
                variant="ghost"
                size="sm"
                disabled={running !== null}
                onClick={ask}
                className="text-fg-muted hover:text-danger"
              >
                <Trash2 aria-hidden />
                Delete version
              </Button>
            )}
          </ConfirmInPlace>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            loading={running === 'copy'}
            disabled={!version || running !== null}
            onClick={() => version && copy(version)}
          >
            Open as a new draft
          </Button>
          <Button
            variant="primary"
            loading={running === 'restore'}
            disabled={!version || running !== null}
            onClick={() => version && restore(version)}
          >
            Restore this version
          </Button>
        </div>
      </div>
    </div>
  );
}
