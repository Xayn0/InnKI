import { StudyDialogs } from '@/features/study';
import { useWorkspaceShortcuts } from '../actions/useWorkspaceShortcuts';
import { useLibraryStore } from '../state/libraryStore';
import { usePlaceStore } from '../state/placeStore';
import { WorkspaceDialogs } from './dialogs/WorkspaceDialogs';
import { useWindowFileDrop } from './explorer/useFileDrop';
import { Home } from './home/Home';
import { NotebookView } from './NotebookView';
import { WorkspaceFailure } from './WorkspaceFailure';

export function Workspace() {
  const shortcutsRef = useWorkspaceShortcuts();

  const status = useLibraryStore((s) => s.status);
  const isFileDropOver = useWindowFileDrop();
  const isHome = usePlaceStore((s) => s.notebookId === null);

  if (status === 'failed') return <WorkspaceFailure />;
  return (
    <div
      ref={shortcutsRef}
      className="fixed inset-x-0 top-(--visible-top) h-(--visible-height) overflow-clip bg-surface"
    >
      {isHome ? <Home /> : <NotebookView />}
      {isFileDropOver && (
        <div
          aria-hidden
          data-window-drop-zone
          className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-surface/85 backdrop-blur-[2px]"
        >
          <p className="rounded-lg bg-surface-raised px-4 py-2 text-sm font-medium text-fg shadow-popover">
            Drop to open in InnKI
          </p>
        </div>
      )}
      <WorkspaceDialogs />
      <StudyDialogs />
    </div>
  );
}
