/**
 * Modal dialog showing earlier saved versions of one document with a real visual preview,
 * "Restore this version", "Open as a new draft", and removing a version early.
 */
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SceneData } from '@/features/canvas/model/types';
import { getRepositories, sceneHash, type DocumentVersion } from '@/services/persistence';
import { Button, Dialog, DialogContent, EmptyState, Spinner, toast } from '@/shared/ui';
import { formatFullTime } from '../model/formatTime';
import { historyErrorMessage, useVersionHistory } from './useVersionHistory';
import { VersionList } from './VersionList';
import { VersionPreview } from './VersionPreview';

export interface VersionHistoryDialogProps {
  documentId: string;
  documentTitle: string;
  /** Flushes pending background version writes for an open session before reading the list. */
  prepareHistory?: () => Promise<void>;
  /** Current live scene if the document is open, used to mark matching versions. */
  getCurrentScene?: () => SceneData | null;
  onRestore: (version: DocumentVersion) => Promise<void>;
  onOpenAsNewDraft: (version: DocumentVersion) => Promise<void>;
  onClose: () => void;
}

export function VersionHistoryDialog({
  documentId,
  documentTitle,
  prepareHistory,
  getCurrentScene,
  onRestore,
  onOpenAsNewDraft,
  onClose,
}: VersionHistoryDialogProps) {
  const { listState, selectedId, setSelectedId, activeVersion, reload, removeFromList } =
    useVersionHistory(documentId, prepareHistory);
  const [busyAction, setBusyAction] = useState<'restore' | 'copy' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [currentHash, setCurrentHash] = useState<string | null>(null);
  useEffect(() => {
    const scene = getCurrentScene?.();
    if (scene) void sceneHash(scene).then(setCurrentHash);
  }, [getCurrentScene]);

  const loadedVersion = activeVersion?.status === 'ready' ? activeVersion.version : null;

  const selectVersion = (id: string) => {
    setConfirmingDelete(false);
    setSelectedId(id);
  };

  const runAction = async (
    kind: 'restore' | 'copy' | 'delete',
    task: () => Promise<void>,
    failureTitle: string,
  ) => {
    setBusyAction(kind);
    try {
      await task();
    } catch (error) {
      toast.error(failureTitle, { description: historyErrorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = () => {
    if (!loadedVersion) return;
    void runAction(
      'restore',
      async () => {
        await onRestore(loadedVersion);
        onClose();
      },
      'Could not restore this version',
    );
  };

  const handleOpenAsNewDraft = () => {
    if (!loadedVersion) return;
    void runAction(
      'copy',
      async () => {
        await onOpenAsNewDraft(loadedVersion);
        onClose();
      },
      'Could not open as a new draft',
    );
  };

  const handleDeleteVersion = () => {
    if (!selectedId) return;
    void runAction(
      'delete',
      async () => {
        await getRepositories().history.deleteVersion(selectedId);
        removeFromList(selectedId);
        setConfirmingDelete(false);
      },
      'Could not delete version',
    );
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title="Version history"
        description={`“${documentTitle}” · Earlier versions are kept for 30 days.`}
        size="lg"
        className="top-[6dvh] flex h-[min(38rem,86dvh)] max-h-none max-w-4xl flex-col overflow-hidden p-0 max-sm:top-[3dvh] max-sm:h-[94dvh] max-sm:w-[calc(100vw-1rem)] [&>div]:mt-3 [&>div]:min-h-0 [&>div]:flex-1 [&>h2]:px-5 [&>h2]:pt-4 [&>p]:px-5"
      >
        <div className="flex h-full flex-col border-t border-border">
          {listState.status === 'loading' ? (
            <div className="flex flex-1 items-center justify-center">
              <Spinner label="Loading version history" />
            </div>
          ) : listState.status === 'unavailable' ? (
            <EmptyState
              className="flex-1 justify-center"
              title="Version history is not available"
              description={listState.message}
            >
              <Button onClick={reload}>Try again</Button>
            </EmptyState>
          ) : listState.versions.length === 0 ? (
            <EmptyState
              className="flex-1 justify-center"
              title="No earlier versions yet"
              description="Earlier states are saved automatically while you make changes to this document."
            />
          ) : (
            <div className="flex min-h-0 flex-1 max-sm:flex-col">
              <VersionList
                versions={listState.versions}
                selectedId={selectedId}
                currentHash={currentHash}
                onSelect={selectVersion}
              />
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {activeVersion === null ? (
                  <div className="flex flex-1 items-center justify-center bg-surface">
                    <Spinner label="Loading version" />
                  </div>
                ) : activeVersion.status === 'failed' ? (
                  <EmptyState
                    className="flex-1 justify-center bg-surface"
                    title="This version could not be loaded"
                    description={activeVersion.message}
                  />
                ) : (
                  <VersionPreview
                    key={activeVersion.version.id}
                    scene={activeVersion.version.scene}
                    versionLabel={formatFullTime(activeVersion.version.savedAt)}
                  />
                )}

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    {confirmingDelete ? (
                      <>
                        <Button
                          variant="danger"
                          size="sm"
                          loading={busyAction === 'delete'}
                          disabled={busyAction !== null}
                          onClick={handleDeleteVersion}
                        >
                          Delete version
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyAction !== null}
                          onClick={() => setConfirmingDelete(false)}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!selectedId || busyAction !== null}
                        onClick={() => setConfirmingDelete(true)}
                        className="text-fg-muted hover:text-danger"
                      >
                        <Trash2 aria-hidden />
                        Delete version
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      loading={busyAction === 'copy'}
                      disabled={!loadedVersion || busyAction !== null}
                      onClick={handleOpenAsNewDraft}
                    >
                      Open as a new draft
                    </Button>
                    <Button
                      variant="primary"
                      loading={busyAction === 'restore'}
                      disabled={!loadedVersion || busyAction !== null}
                      onClick={handleRestore}
                    >
                      Restore this version
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
