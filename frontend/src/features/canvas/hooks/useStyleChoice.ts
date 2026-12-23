import { useStore } from 'zustand';
import { useShallow } from 'zustand/shallow';
import { selectionStyle, styleSelection, type SelectionStyle } from '../state/selectionStyle';
import { isStyledTool, useToolStore, type ToolStyle } from '../state/toolStore';
import { useCanvas } from './canvasContext';

export interface StyleChoice extends SelectionStyle {
  /** While a tool without a style is in use, the choices are only a way back to the pen. */
  isActive: boolean;
  pick(choice: Partial<ToolStyle>): void;
}

/**
 * What the color and size buttons are about: the selection if it has ink or text in it, otherwise the
 * active tool, or the pen if that one has no style. Picking a style for a tool also activates it.
 */
export function useStyleChoice(): StyleChoice {
  const { store } = useCanvas();
  const selected = useStore(store, useShallow(selectionStyle));
  const activeTool = useToolStore((state) => state.tool);
  const tool = isStyledTool(activeTool) ? activeTool : 'pen';
  const style = useToolStore((state) => state.styles[tool]);

  if (selected) {
    const pick = (choice: Partial<ToolStyle>) => styleSelection(store, selected.tool, choice);
    return { ...selected, isActive: true, pick };
  }
  const pick = (choice: Partial<ToolStyle>) => {
    const { setStyle, setTool } = useToolStore.getState();
    setStyle(tool, choice);
    setTool(tool);
  };
  return { ...style, tool, isActive: activeTool === tool, pick };
}
