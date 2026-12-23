import { Ellipsis } from 'lucide-react';
import { useStore } from 'zustand';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@/shared/ui';
import { SetPaperCommand } from '../commands/SetPaperCommand';
import { useCanvas } from '../hooks/canvasContext';
import type { PaperStyle } from '../model/types';
import { useToolStore } from '../state/toolStore';

const PAPERS: Array<{ value: PaperStyle; label: string }> = [
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'lines', label: 'Lines' },
  { value: 'blank', label: 'Blank' },
];

/**
 * The way back to the drawing, and settings that are changed rarely: the paper pattern, and whether
 * fingers draw. In narrow panes, where the zoom menu is hidden, this is the only place for zooming.
 */
export function CanvasOptionsMenu() {
  const { store, camera } = useCanvas();
  const paper = useStore(store, (state) => state.scene.paper);
  const fingerDrawing = useToolStore((state) => state.fingerDrawing);
  const setFingerDrawing = useToolStore((state) => state.setFingerDrawing);

  const setPaper = (value: PaperStyle) => {
    const { scene, execute } = store.getState();
    if (value === scene.paper) return;
    execute(SetPaperCommand.fromScene(scene, value));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Canvas options">
          <Ellipsis />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10}>
        <DropdownMenuItem shortcut="1" onSelect={() => camera.fitContent(store.getState().scene)}>
          Fit content
        </DropdownMenuItem>
        <DropdownMenuItem shortcut="0" onSelect={() => camera.zoomTo(1)}>
          Zoom to 100%
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Paper</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={paper}>
          {PAPERS.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value} onSelect={() => setPaper(value)}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={fingerDrawing} onCheckedChange={setFingerDrawing}>
          Draw with finger
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
