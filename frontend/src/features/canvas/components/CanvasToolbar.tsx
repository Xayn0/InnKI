import { Redo2, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { IconButton, Separator } from '@/shared/ui';
import { useCanvas } from '../hooks/canvasContext';
import { CanvasOptionsMenu } from './CanvasOptionsMenu';
import { ToolPicker } from './ToolPicker';
import { ToolStyleControls } from './ToolStyleControls';
import { ZoomMenu } from './ZoomMenu';

export function CanvasToolbar({ menuItems }: { menuItems?: ReactNode }) {
  const { store } = useCanvas();
  const canUndo = useStore(store, (state) => state.canUndo);
  const canRedo = useStore(store, (state) => state.canRedo);
  const { undo, redo } = store.getState();

  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"

      onMouseDown={(event) => event.preventDefault()}

      className="absolute top-3 left-1/2 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 items-center overflow-x-auto rounded-lg bg-surface-raised p-1 shadow-popover [scrollbar-width:none] @lg:gap-0.5"
    >
      <ToolPicker />
      <ToolbarSeparator />
      <ToolStyleControls />
      <ToolbarSeparator />
      <IconButton label="Undo" shortcut="Mod+Z" disabled={!canUndo} onClick={undo}>
        <Undo2 />
      </IconButton>
      <IconButton
        label="Redo"
        shortcut="Mod+Shift+Z"
        disabled={!canRedo}
        onClick={redo}

        className="@max-sm:hidden"
      >
        <Redo2 />
      </IconButton>
      <ToolbarSeparator />
      <ZoomMenu />
      <CanvasOptionsMenu items={menuItems} />
    </div>
  );
}

function ToolbarSeparator() {
  return <Separator orientation="vertical" className="mx-1 my-1.5 @max-lg:hidden" />;
}
