/** An open notebook: sidebar, editors and assistant, side by side. */
import { PanelLeft, PanelRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useLibraryStore } from '../state/libraryStore';
import { useIsCompactScreen, usePanelStore } from '../state/panelStore';
import { AssistantDock } from './AssistantDock';
import { EditorArea } from './editor/EditorArea';
import { AssistantDot } from './shell/AssistantDot';
import { PanelRoomContext } from './shell/panelRoomContext';
import { PanelToggle } from './shell/PanelToggle';
import { SidePanel } from './shell/SidePanel';
import { usePanelRooms } from './shell/usePanelRooms';
import { Sidebar } from './sidebar/Sidebar';

export function NotebookView() {
  const isReady = useLibraryStore((s) => s.status === 'ready');
  const isCompact = useIsCompactScreen();
  const isCovered = usePanelStore((s) => isCompact && s.drawer === 'sidebar');
  const panelRooms = usePanelRooms();
  const setPanelOpen = usePanelStore((s) => s.setPanelOpen);

  return (
    <>
      <PanelToggle panel="sidebar" side="left">
        <PanelLeft />
      </PanelToggle>
      <SidePanel panel="sidebar" side="left" label="Sidebar">
        <Sidebar />
      </SidePanel>
      <PanelRoomContext value={panelRooms}>
        <main inert={isCovered} className="h-full">
          {isReady && <EditorArea />}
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
    </>
  );
}
