/** Shows earlier versions of a document, to restore one, to copy it into a new draft or to delete it. */
import { useCallback, useEffect, useState } from 'react';
import type { SceneData } from '@/features/canvas/model/types';
import {
  getRepositories,
  sceneHash,
  type DocumentVersion,
  type DocumentVersionMeta,
} from '@/services/persistence';
import { EmptyState } from '@/shared/ui';
import { useLoaded } from '../state/useLoaded';
import { Loaded } from './Loaded';
import { TallDialog } from './TallDialog';
import { VersionDetails } from './VersionDetails';
import { VersionList } from './VersionList';

interface VersionHistoryDialogProps {
  documentId: string;
  documentTitle: string;
  /** Awaited before the versions are listed. */
  prepareHistory: () => Promise<void>;
  /** What is on the canvas now, or null if the document is not open. */
  getCurrentScene: () => SceneData | null;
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
  const listVersions = useCallback(async () => {
    await prepareHistory();
    return getRepositories().history.listVersions(documentId);
  }, [documentId, prepareHistory]);
  const { state, reload } = useLoaded(listVersions);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [currentHash, setCurrentHash] = useState<string | null>(null);
  useEffect(() => {
    const scene = getCurrentScene();
    if (scene) void sceneHash(scene).then(setCurrentHash);
  }, [getCurrentScene]);

  const renderVersions = (versions: DocumentVersionMeta[]) => {
    const selected = versions.find(({ id }) => id === selectedId) ?? versions[0];
    if (!selected) {
      return (
        <EmptyState
          className="flex-1 justify-center"
          title="No earlier versions yet"
          description="Earlier states are saved automatically while you make changes to this document."
        />
      );
    }
    return (
      <div className="flex min-h-0 flex-1 max-sm:flex-col">
        <VersionList
          versions={versions}
          selectedId={selected.id}
          currentHash={currentHash}
          onSelect={setSelectedId}
        />
        <VersionDetails
          key={selected.id}
          versionId={selected.id}
          onRestore={onRestore}
          onOpenAsNewDraft={onOpenAsNewDraft}
          onDeleted={reload}
          onClose={onClose}
        />
      </div>
    );
  };

  return (
    <TallDialog
      title="Version history"
      description={`“${documentTitle}” · Earlier versions are kept for up to 30 days.`}
      className="top-[6dvh] h-[min(38rem,86dvh)] max-w-4xl max-sm:top-[3dvh] max-sm:h-[94dvh] max-sm:w-[calc(100vw-1rem)]"
      onClose={onClose}
    >
      <Loaded
        state={state}
        loadingLabel="Loading version history"
        failureTitle="Version history is not available"
        onRetry={reload}
      >
        {renderVersions}
      </Loaded>
    </TallDialog>
  );
}
