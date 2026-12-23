/** The whole app window: sidebar, editors and assistant, side by side. */
import { PanelLeft, PanelRight } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { useWorkspaceShortcuts } from '../actions/useWorkspaceShortcuts';
import { startWorkspace } from '../lifecycle/startWorkspace';
import { useReturnToSettings } from '../lifecycle/useReturnToSettings';
import { useLibraryStore } from '../state/libraryStore';
import { useIsCompactScreen, usePanelStore } from '../state/panelStore';
import { AssistantDock } from './AssistantDock';
import { WorkspaceDialogs } from './dialogs/WorkspaceDialogs';
import { EditorArea } from './editor/EditorArea';
import { AssistantDot } from './shell/AssistantDot';
import { PanelRoomContext } from './shell/panelRoomContext';
import { PanelToggle } from './shell/PanelToggle';
import { SidePanel } from './shell/SidePanel';
import { usePanelRooms } from './shell/usePanelRooms';
import { Sidebar } from './sidebar/Sidebar';
import { WorkspaceFailure } from './WorkspaceFailure';

export function Workspace() {
  const isAuthKnown = useAuth().status !== 'loading';
  useEffect(() => {
    if (isAuthKnown) startWorkspace();
  }, [isAuthKnown]);
  useWorkspaceShortcuts();

  const status = useLibraryStore((s) => s.status);
  useReturnToSettings(status === 'ready');
  const isCompact = useIsCompactScreen();
  const isCovered = usePanelStore((s) => isCompact && s.drawer === 'sidebar');
  const panelRooms = usePanelRooms();
  const setPanelOpen = usePanelStore((s) => s.setPanelOpen);

  if (status === 'failed') return <WorkspaceFailure />;
  return (
    <div className="fixed inset-x-0 top-(--visible-top) h-(--visible-height) overflow-hidden bg-surface">
      <PanelToggle panel="sidebar" side="left">
        <PanelLeft />
      </PanelToggle>
      <SidePanel panel="sidebar" side="left" label="Sidebar">
        <Sidebar />
      </SidePanel>
      <PanelRoomContext value={panelRooms}>
        <main inert={isCovered} className="h-full">
          {status === 'ready' && <EditorArea />}
        </main>
      </PanelRoomContext>
      <PanelToggle panel="assistant" side="right">
        <PanelRight />
        <AssistantDot />
      </PanelToggle>
      <SidePanel panel="assistant" side="right" label="Assistant">
        <AssistantDock />
      </SidePanel>
      {isCompact && (
        <div
          aria-hidden
          onClick={() => setPanelOpen('sidebar', false)}
          className={cn(
            // Lighter than the scrim of a dialog, which can open on top of it.
            'fixed inset-0 z-30 bg-scrim/50 transition-opacity duration-(--panel-slide)',
            !isCovered && 'pointer-events-none opacity-0',
          )}
        />
      )}
      <WorkspaceDialogs />
    </div>
  );
}
