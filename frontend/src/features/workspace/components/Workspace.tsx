/** The whole app window: sidebar, editors and assistant, side by side. */
import { useEffect } from 'react';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { useWorkspaceShortcuts } from '../actions/useWorkspaceShortcuts';
import { startWorkspace } from '../lifecycle/startWorkspace';
import { useLibraryStore } from '../state/libraryStore';
import { useIsCompactScreen, usePanelStore } from '../state/panelStore';
import { AssistantDock } from './AssistantDock';
import { WorkspaceDialogs } from './dialogs/WorkspaceDialogs';
import { EditorArea } from './editor/EditorArea';
import { SidePanel } from './shell/SidePanel';
import { Sidebar } from './sidebar/Sidebar';
import { WorkspaceFailure } from './WorkspaceFailure';

export function Workspace() {
  const isAuthKnown = useAuth().status !== 'loading';
  useEffect(() => {
    if (isAuthKnown) startWorkspace();
  }, [isAuthKnown]);
  useWorkspaceShortcuts();

  const status = useLibraryStore((s) => s.status);
  const isCompact = useIsCompactScreen();
  const drawer = usePanelStore((s) => (isCompact ? s.drawer : null));
  const isCovered = drawer === 'sidebar';
  const setPanelOpen = usePanelStore((s) => s.setPanelOpen);

  if (status === 'failed') return <WorkspaceFailure />;
  return (
    <div className="fixed inset-x-0 top-(--visible-top) flex h-(--visible-height) overflow-hidden bg-surface">
      <SidePanel panel="sidebar" side="left" label="Sidebar">
        <Sidebar />
      </SidePanel>
      <main
        inert={isCovered}
        className={cn(
          'min-w-0 flex-1',
          // People keep writing while the assistant is open, and it places its answers in the visible
          // part of the canvas. So the canvas makes room for that drawer, except on phones.
          drawer === 'assistant' && 'sm:mr-88',
        )}
      >
        {status === 'ready' && <EditorArea />}
      </main>
      <SidePanel panel="assistant" side="right" label="Assistant">
        <AssistantDock />
      </SidePanel>
      {isCompact && (
        <div
          aria-hidden
          onClick={() => setPanelOpen('sidebar', false)}
          className={cn(
            // Lighter than the scrim of a dialog, which can open on top of it.
            'fixed inset-0 z-30 bg-scrim/50 transition-opacity duration-300',
            !isCovered && 'pointer-events-none opacity-0',
          )}
        />
      )}
      <WorkspaceDialogs />
    </div>
  );
}
