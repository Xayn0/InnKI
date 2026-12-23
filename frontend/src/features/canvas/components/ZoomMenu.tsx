import { useStore } from 'zustand';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui';
import { useCanvas } from '../hooks/canvasContext';

/** Shows the zoom level and offers the usual zoom steps. */
export function ZoomMenu() {
  const { store, view, camera } = useCanvas();
  // Rounded, so this renders only when the number shown changes, and never while panning.
  const percent = useStore(view, (state) => Math.round(state.camera.zoom * 100));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Zoom: ${percent}%`}
        className="pressable h-8 w-12 shrink-0 rounded-md text-xs text-fg-muted tabular-nums hover:bg-surface-hover hover:text-fg data-[state=open]:bg-surface-active pointer-coarse:h-10 @max-lg:hidden"
      >
        {percent}%
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10}>
        <DropdownMenuItem shortcut="Mod++" onSelect={() => camera.zoomIn()}>
          Zoom in
        </DropdownMenuItem>
        <DropdownMenuItem shortcut="Mod+-" onSelect={() => camera.zoomOut()}>
          Zoom out
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem shortcut="0" onSelect={() => camera.zoomTo(1)}>
          Zoom to 100%
        </DropdownMenuItem>
        <DropdownMenuItem shortcut="1" onSelect={() => camera.fitContent(store.getState().scene)}>
          Fit content
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
