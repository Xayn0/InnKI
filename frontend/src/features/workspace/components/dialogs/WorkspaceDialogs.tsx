/** Renders whichever dialog is open. The larger ones are loaded when they are first needed. */
import { lazy, Suspense, useCallback, useEffect, useMemo } from 'react';
import { AuthDialog } from '@/features/auth';
import { RecentlyDeletedDialog, VersionHistoryDialog } from '@/features/history';
import { loadOneNoteImportDialog } from '@/features/onenote';
import { assertNever } from '@/shared/lib/assert';
import { dismissDeleteMessage } from '../../actions/deleteItems';
import { openVersionAsNewDraft, restoreDocumentVersion } from '../../actions/libraryActions';
import { finishOneNoteImport } from '../../actions/shareActions';
import { flushSessions, getReadySession } from '../../sessions/sessionStore';
import { useLibraryStore } from '../../state/libraryStore';
import { openInEditor } from '../../state/navigation';
import { useUiStore, type WorkspaceDialog } from '../../state/uiStore';
import { DeleteDialog } from './DeleteDialog';
import { NotebookNameDialog } from './NotebookNameDialog';
import { SignOutUnsavedDialog } from './SignOutUnsavedDialog';

const CommandPalette = lazy(async () => ({
  default: (await import('./CommandPalette')).CommandPalette,
}));
const QuickOpen = lazy(async () => ({ default: (await import('./QuickOpen')).QuickOpen }));
const MoveDialog = lazy(async () => ({ default: (await import('./MoveDialog')).MoveDialog }));
const NotePicker = lazy(async () => ({ default: (await import('./NotePicker')).NotePicker }));
const SettingsDialog = lazy(async () => ({
  default: (await import('../settings/SettingsDialog')).SettingsDialog,
}));
const OneNoteImportDialog = lazy(loadOneNoteImportDialog);

export function WorkspaceDialogs() {
  const dialog = useUiStore((s) => s.dialog);
  const closeDialog = useUiStore((s) => s.closeDialog);
  if (!dialog) return null;
  return <Suspense>{renderDialog(dialog, closeDialog)}</Suspense>;
}

function renderDialog(dialog: WorkspaceDialog, onClose: () => void) {
  switch (dialog.type) {
    case 'command-palette':
      return <CommandPalette onClose={onClose} />;
    case 'quick-open':
      return <QuickOpen onClose={onClose} />;
    case 'settings':
      return <SettingsDialog section={dialog.section} onClose={onClose} />;
    case 'sign-in':
      return <AuthDialog open onOpenChange={onClose} beforeLeaving={flushSessions} />;
    case 'sign-out-unsaved':
      return <SignOutUnsavedDialog place={dialog.place} onClose={onClose} />;
    case 'delete':
      return <DeleteDialog {...dialog} onClose={onClose} />;
    case 'move':
      return <MoveDialog items={dialog.items} onClose={onClose} />;
    case 'name-notebook':
      return <NotebookNameDialog notebookId={dialog.notebookId} onClose={onClose} />;
    case 'version-history':
      return <DocumentVersionHistory documentId={dialog.documentId} onClose={onClose} />;
    case 'recently-deleted':
      return <WorkspaceRecentlyDeleted onClose={onClose} />;
    case 'import-onenote':
      return (
        <OneNoteImportDialog
          folderId={dialog.folderId}
          onImported={(summary) => finishOneNoteImport(summary, dialog.folderId)}
          onClose={onClose}
        />
      );
    case 'choose-note':
      return (
        <NotePicker
          notes={dialog.notes}
          // Closing first, so that the focus can go back to the question.
          onChoose={(note) => {
            onClose();
            dialog.onChoose(note);
          }}
        />
      );
    default:
      return assertNever(dialog);
  }
}

function DocumentVersionHistory({
  documentId,
  onClose,
}: {
  documentId: string;
  onClose: () => void;
}) {
  const document = useLibraryStore((s) => s.documents.find((item) => item.id === documentId));
  const prepareHistory = useCallback(async () => {
    await getReadySession(documentId)?.prepareHistory();
  }, [documentId]);
  const getCurrentScene = useCallback(
    () => getReadySession(documentId)?.scene.getState().scene ?? null,
    [documentId],
  );
  if (!document) return null;
  return (
    <VersionHistoryDialog
      documentId={documentId}
      documentTitle={document.title}
      prepareHistory={prepareHistory}
      getCurrentScene={getCurrentScene}
      onRestore={(version) => restoreDocumentVersion(documentId, version)}
      onOpenAsNewDraft={(version) => openVersionAsNewDraft(document, version)}
      onClose={onClose}
    />
  );
}

function WorkspaceRecentlyDeleted({ onClose }: { onClose: () => void }) {
  useEffect(dismissDeleteMessage, []);
  const folders = useLibraryStore((s) => s.folders);
  const folderNames = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder.name])),
    [folders],
  );
  const handleRestored = async (documentId?: string) => {
    await useLibraryStore.getState().reload();
    if (documentId) openInEditor(documentId);
  };
  return (
    <RecentlyDeletedDialog
      folderNames={folderNames}
      onRestored={handleRestored}
      onClose={onClose}
    />
  );
}
